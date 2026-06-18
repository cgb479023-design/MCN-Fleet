import { SysLogService } from '../services/sysLogService';
import fs from 'fs';
import path from 'path';

/**
 * 🌐 L1 反检测层：代理池管理器 (V3 - Clash TUN 兼容版)
 * 
 * 当 Clash Verge 开启 TUN (虚拟网卡) + 全局模式时:
 *   - 所有系统流量已自动通过 Clash 路由
 *   - Playwright 无需设置任何 proxy 参数
 *   - ProxyPool 只需通过 Clash RESTful API 切换出口节点
 * 
 * Clash API 端口自动探测:
 *   尝试 9090 → 9097 → 19090 等常用端口
 */

export interface ProxyConfig {
    server: string;
    username?: string;
    password?: string;
}

export interface ClashConfig {
    /** Clash 外部控制器 API 地址 */
    apiUrl: string;
    /** Clash API 密钥 */
    secret?: string;
    /** Clash 混合代理端口 (仅非 TUN 模式需要) */
    mixedPort: number;
    /** 是否使用 TUN 模式 (自动全局代理, Playwright 无需 proxy 参数) */
    tunMode: boolean;
}

export class ProxyPool {
    private proxies: ProxyConfig[] = [];
    private assignmentMap: Map<string, number> = new Map();
    private clashConfig: ClashConfig;
    private clashNodes: string[] = [];
    private clashApiReady = false;
    private static readonly CONFIG_PATH = path.join(process.cwd(), 'config', 'proxies.json');
    private static readonly CLASH_CONFIG_PATH = path.join(process.cwd(), 'config', 'clash.json');

    // Common Clash API ports to try
    private static readonly CLASH_PORTS = [9090, 9097, 19090, 36925, 7891];

    constructor() {
        this.clashConfig = {
            apiUrl: 'http://127.0.0.1:9090',
            mixedPort: 7890,
            tunMode: true, // Default: assume TUN mode
        };
        this.loadClashConfig();
        this.loadProxies();
    }

    private loadClashConfig(): void {
        try {
            if (fs.existsSync(ProxyPool.CLASH_CONFIG_PATH)) {
                const raw = JSON.parse(fs.readFileSync(ProxyPool.CLASH_CONFIG_PATH, 'utf-8'));
                this.clashConfig = { ...this.clashConfig, ...raw };
            }
            SysLogService.info(`[ProxyPool] 🌐 Clash Config: API=${this.clashConfig.apiUrl}, TUN=${this.clashConfig.tunMode}`);
        } catch (e: any) {
            SysLogService.warn(`[ProxyPool] Clash config load failed: ${e.message}`);
        }
    }

    private loadProxies(): void {
        try {
            if (fs.existsSync(ProxyPool.CONFIG_PATH)) {
                const raw = JSON.parse(fs.readFileSync(ProxyPool.CONFIG_PATH, 'utf-8'));
                // Filter out placeholder/example entries
                this.proxies = (raw as any[])
                    .map((entry: any) => typeof entry === 'string' ? { server: entry } : entry as ProxyConfig)
                    .filter(p => !p.server.includes('example.com'));
                if (this.proxies.length > 0) {
                    SysLogService.info(`[ProxyPool] 🌐 Loaded ${this.proxies.length} direct proxies.`);
                }
            }
        } catch (e: any) {
            SysLogService.error(`[ProxyPool] Failed to load proxies: ${e.message}`);
        }
    }

    /**
     * 自动探测 Clash API 端口并连接
     */
    public async autoDetectClashApi(): Promise<boolean> {
        // First try the configured port
        const configuredPort = new URL(this.clashConfig.apiUrl).port || '9090';
        const portsToTry = [parseInt(configuredPort), ...ProxyPool.CLASH_PORTS.filter(p => p !== parseInt(configuredPort))];

        for (const port of portsToTry) {
            try {
                const headers: any = { 'Content-Type': 'application/json' };
                if (this.clashConfig.secret) {
                    headers['Authorization'] = `Bearer ${this.clashConfig.secret}`;
                }
                const resp = await fetch(`http://127.0.0.1:${port}/version`, {
                    headers,
                    signal: AbortSignal.timeout(2000),
                });
                if (resp.ok) {
                    const data = await resp.json() as any;
                    this.clashConfig.apiUrl = `http://127.0.0.1:${port}`;
                    this.clashApiReady = true;
                    SysLogService.info(`[ProxyPool] ✅ Clash API 连接成功! Port=${port}, Version=${data.version || 'unknown'}`);
                    return true;
                }
            } catch {
                // Try next port
            }
        }

        SysLogService.warn(`[ProxyPool] ❌ 无法连接 Clash API (尝试端口: ${portsToTry.join(', ')})`);
        return false;
    }

    /**
     * 通过 Clash RESTful API 获取所有可用代理节点
     */
    public async fetchClashNodes(): Promise<string[]> {
        // Auto-detect API port first
        if (!this.clashApiReady) {
            await this.autoDetectClashApi();
        }
        if (!this.clashApiReady) return [];

        try {
            const headers: any = { 'Content-Type': 'application/json' };
            if (this.clashConfig.secret) {
                headers['Authorization'] = `Bearer ${this.clashConfig.secret}`;
            }
            const resp = await fetch(`${this.clashConfig.apiUrl}/proxies`, {
                headers,
                signal: AbortSignal.timeout(5000),
            });
            const data = await resp.json() as any;

            // Extract usable proxy names (exclude system groups)
            const excluded = new Set(['DIRECT', 'REJECT', 'GLOBAL', 'PROXY', '自动选择', '故障转移', '负载均衡']);
            this.clashNodes = Object.keys(data.proxies || {}).filter(name => {
                const proxy = data.proxies[name];
                return proxy.type !== 'Selector' && proxy.type !== 'URLTest' &&
                    proxy.type !== 'Fallback' && proxy.type !== 'LoadBalance' &&
                    !excluded.has(name) && !name.startsWith('❗');
            });

            SysLogService.info(`[ProxyPool] 🌐 获取到 ${this.clashNodes.length} 个可用节点`);
            return this.clashNodes;
        } catch (e: any) {
            SysLogService.warn(`[ProxyPool] Clash API 节点获取失败: ${e.message}`);
            return [];
        }
    }

    /**
     * 通过 Clash API 将全局代理切换到指定节点
     */
    public async switchClashNode(nodeName: string, group: string = 'GLOBAL'): Promise<boolean> {
        if (!this.clashApiReady) return false;

        try {
            const headers: any = { 'Content-Type': 'application/json' };
            if (this.clashConfig.secret) {
                headers['Authorization'] = `Bearer ${this.clashConfig.secret}`;
            }
            const resp = await fetch(`${this.clashConfig.apiUrl}/proxies/${encodeURIComponent(group)}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({ name: nodeName }),
            });

            if (resp.status === 204 || resp.ok) {
                SysLogService.info(`[ProxyPool] 🌐 切换节点: ${nodeName}`);
                return true;
            }
            return false;
        } catch (e: any) {
            SysLogService.warn(`[ProxyPool] 节点切换失败: ${e.message}`);
            return false;
        }
    }

    /**
     * 为 Profile 分配一个 Clash 节点 (轮询)
     */
    public async assignClashNodeForProfile(profileId: string): Promise<string | null> {
        if (this.clashNodes.length === 0) {
            await this.fetchClashNodes();
        }
        if (this.clashNodes.length === 0) return null;

        const idx = this.assignmentMap.size % this.clashNodes.length;
        this.assignmentMap.set(profileId, idx);

        const node = this.clashNodes[idx];
        SysLogService.info(`[ProxyPool] 🌐 分配节点 "${node}" → ${profileId}`);
        return node;
    }

    /**
     * 获取 Playwright 代理参数
     * 
     * TUN 模式下返回 undefined (不需要代理参数, OS 层面已经路由)
     * 非 TUN 模式下返回 Clash 本地端口
     */
    public getPlaywrightProxy(profileId: string): { server: string; username?: string; password?: string } | undefined {
        const disableProxy = String(process.env.PLAYWRIGHT_DISABLE_PROXY || '').trim().toLowerCase();
        if (disableProxy === '1' || disableProxy === 'true' || disableProxy === 'yes' || disableProxy === 'on') {
            return undefined;
        }

        // TUN 模式: 不需要任何代理参数, 流量已被系统级代理
        if (this.clashConfig.tunMode) {
            return undefined;
        }

        // 非 TUN 模式: 如果有直连代理列表，使用它
        if (this.proxies.length > 0) {
            if (!this.assignmentMap.has(profileId)) {
                const idx = this.assignmentMap.size % this.proxies.length;
                this.assignmentMap.set(profileId, idx);
            }
            const idx = this.assignmentMap.get(profileId)!;
            const proxy = this.proxies[idx];
            // Skip SOCKS5 with auth (Playwright doesn't support it)
            if (proxy.server.startsWith('socks5://') && proxy.username) {
                return undefined;
            }
            return { server: proxy.server, username: proxy.username, password: proxy.password };
        }

        // 非 TUN 模式且无直连代理: 使用 Clash 本地端口
        return {
            server: `http://127.0.0.1:${this.clashConfig.mixedPort}`,
        };
    }

    /** 是否处于 TUN 模式 */
    public get isTunMode(): boolean {
        return this.clashConfig.tunMode;
    }

    /** Clash API 是否可用 */
    public get isClashReady(): boolean {
        return this.clashApiReady;
    }

    public get size(): number {
        return Math.max(this.proxies.length, this.clashNodes.length);
    }

    public save(): void {
        const dir = path.dirname(ProxyPool.CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(ProxyPool.CONFIG_PATH, JSON.stringify(this.proxies, null, 2), 'utf-8');
    }
}
