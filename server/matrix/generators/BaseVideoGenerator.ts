import { BrowserContext, Page, chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { SysLogService } from '../../services/sysLogService';
import { StealthProfile } from '../StealthProfile';
import { ProxyPool } from '../ProxyPool';
import crypto from 'crypto';

type PersistentLaunchOptions = NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>;

export abstract class BaseVideoGenerator {
    protected context: BrowserContext | null = null;
    protected page: Page | null = null;
    protected readonly platformName: string;
    protected readonly profileId: string;
    protected readonly userDataDir: string;
    protected static proxyPool = new ProxyPool();

    constructor(platformName: string, channelId: string) {
        this.platformName = platformName;
        // Group profiles by channel to share cookies per channel
        this.profileId = `${platformName}_${channelId}`;
        // Prioritize existing .playwright-fleet profiles, fall back to .playwright-generators
        const fleetDir = path.join(process.cwd(), '.playwright-fleet', `profile_${channelId}`);
        const fleetPlatformDir = path.join(process.cwd(), '.playwright-fleet', `profile_${this.profileId}`);
        const genDir = path.join(process.cwd(), '.playwright-generators', `profile_${this.profileId}`);

        const isChromiumProfile = (dir: string): boolean => {
            try {
                const localState = path.join(dir, 'Local State');
                const defaultDir = path.join(dir, 'Default');
                if (!fs.existsSync(localState) || !fs.existsSync(defaultDir)) return false;
                const chromiumMarkers = [
                    path.join(defaultDir, 'Preferences'),
                    path.join(defaultDir, 'Network', 'Cookies'),
                    path.join(defaultDir, 'Login Data'),
                    path.join(dir, 'Last Version')
                ].some((name) => fs.existsSync(name));
                if (chromiumMarkers) return true;
                const firefoxMarkers = ['cookies.sqlite', 'places.sqlite', 'prefs.js', 'xulstore.json'].some((name) => fs.existsSync(path.join(dir, name)));
                return !firefoxMarkers;
            } catch {
                return false;
            }
        };

        if (fs.existsSync(fleetDir) && isChromiumProfile(fleetDir)) {
            this.userDataDir = fleetDir;
        } else if (fs.existsSync(fleetPlatformDir)) {
            this.userDataDir = fleetPlatformDir;
        } else if (fs.existsSync(genDir)) {
            this.userDataDir = genDir;
        } else {
            this.userDataDir = fleetPlatformDir;
        }
    }

    private deepCleanupLockedFiles(dir: string) {
        if (!fs.existsSync(dir)) return;
        const skipNames = new Set([
            'LOCK',
            'SingletonCookie',
            'SingletonLock',
            'SingletonSocket',
            'parent.lock',
            'lock',
            '.parentlock'
        ]);

        try {
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                if (skipNames.has(item)) {
                    try {
                        if (fs.statSync(fullPath).isDirectory()) {
                            fs.rmSync(fullPath, { recursive: true, force: true });
                        } else {
                            fs.unlinkSync(fullPath);
                        }
                    } catch {
                    }
                } else if (fs.statSync(fullPath).isDirectory()) {
                    this.deepCleanupLockedFiles(fullPath);
                }
            }
        } catch {
        }
    }

    /**
     * Bootstraps the Playwright stealth engine.
     */
    protected async init(): Promise<void> {
        if (this.context && this.page) return;

        SysLogService.info(`[${this.platformName}] Initializing Generation Engine for profile: ${this.profileId}`);
        SysLogService.info(`[${this.platformName}] Using generator profile dir: ${this.userDataDir}`);

        if (!fs.existsSync(this.userDataDir)) {
            fs.mkdirSync(this.userDataDir, { recursive: true });
        }
        this.deepCleanupLockedFiles(this.userDataDir);
        this.assertProfileNotInUse();

        const fingerprint = StealthProfile.generate(this.profileId);
        const proxy = BaseVideoGenerator.proxyPool.getPlaywrightProxy(this.profileId);

        const launchOptions: PersistentLaunchOptions = {
            headless: process.env.HEADLESS !== 'false', // Support manual verification
            executablePath: this.resolveExecutablePath(),
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--mute-audio',
                '--window-size=1920,1080'
            ]
        };

        if (proxy) launchOptions.proxy = proxy;

        await this.initBrowserContextWithFallback(launchOptions, fingerprint);
        if (!this.page) throw new Error(`[${this.platformName}] Browser page failed to initialize.`);

        // Generation can take up to 5-10 minutes. Set a generous timeout.
        this.page.setDefaultTimeout(600000);
    }

    protected resolveExecutablePath(): string | undefined {
        const requested = String(process.env.GENERATOR_BROWSER || '').trim().toLowerCase();
        if (requested === 'chromium' || process.env.E2E_GENERATOR_USE_BUNDLED_CHROMIUM === 'true') {
            return undefined;
        }
        const chromePath = 'H:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
        const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
        if (requested === 'chrome') return fs.existsSync(chromePath) ? chromePath : undefined;
        if (requested === 'edge') return fs.existsSync(edgePath) ? edgePath : undefined;
        if (fs.existsSync(chromePath)) return chromePath;
        return fs.existsSync(edgePath) ? edgePath : undefined;
    }

    private assertProfileNotInUse(): void {
        if (process.platform !== 'win32') return;

        const escapedProfile = this.userDataDir.replace(/'/g, "''");
        const command = [
            "& {",
            `$profile = '${escapedProfile}'`,
            "Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -like \"*$profile*\" } | Select-Object -First 1 -ExpandProperty ProcessId",
            "}"
        ].join('; ');

        let ownerPid = '';
        try {
            ownerPid = execFileSync('powershell.exe', ['-NoProfile', '-Command', command], {
                encoding: 'utf8',
                timeout: 5000,
                windowsHide: true
            }).trim();
        } catch {
            return;
        }

        if (ownerPid) {
            throw new Error(
                `[${this.platformName}] Persistent browser profile is already in use by PID ${ownerPid}: ${this.userDataDir}. Close the login/verification browser and press Ctrl+C in its terminal before running generation.`
            );
        }
    }

    private async initBrowserContextWithFallback(
        launchOptions: PersistentLaunchOptions,
        fingerprint: ReturnType<typeof StealthProfile.generate>
    ): Promise<void> {
        try {
            await this.initBrowserContext(launchOptions, fingerprint);
        } catch (error) {
            if (!launchOptions.executablePath) {
                throw error;
            }

            await this.context?.close().catch(() => undefined);
            this.context = null;
            this.page = null;

            SysLogService.warn(
                `[${this.platformName}] Edge browser init failed for profile ${this.profileId}; retrying with bundled Chromium. ${error instanceof Error ? error.message : String(error)}`
            );

            const fallbackOptions: PersistentLaunchOptions = {
                ...launchOptions,
                executablePath: undefined
            };

            await this.initBrowserContext(fallbackOptions, fingerprint);
        }
    }

    private async initBrowserContext(
        launchOptions: PersistentLaunchOptions,
        fingerprint: ReturnType<typeof StealthProfile.generate>
    ): Promise<void> {
        const timeoutMs = (() => {
            const value = Number(process.env.GENERATOR_LAUNCH_TIMEOUT_MS);
            return Number.isFinite(value) && value > 0 ? value : 90000;
        })();

        const context = await Promise.race([
            chromium.launchPersistentContext(this.userDataDir, launchOptions),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error(
                `[${this.platformName}] Browser launch timed out after ${timeoutMs}ms.`
            )), timeoutMs))
        ]);
        await context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
        const page = await context.newPage();
        this.context = context;
        this.page = page;
    }

    /**
     * Intercept logs or network requests to capture Blob/Base64 MP4 streams.
     * This embodies the "Log Interceptor" resilience.
     */
    protected async interceptVideoFile(page: Page, urlPattern: RegExp, timeoutMs: number = 300000): Promise<Buffer> {
        return new Promise((resolve, reject) => {
            let settled = false;
            const finalize = (fn: () => void) => {
                if (settled) return;
                settled = true;
                clearTimeout(timeout);
                page.off('response', handleResponse);
                fn();
            };

            const timeout = setTimeout(() => {
                finalize(() => reject(new Error(`[${this.platformName}] Video interception timed out after ${timeoutMs}ms.`)));
            }, timeoutMs);

            const handleResponse = async (response: any) => {
                if (settled) return;
                if (urlPattern.test(response.url()) && response.status() === 200) {
                    try {
                        const buffer = await response.body();
                        // Validate it's actually an MP4 or valid media by length
                        if (buffer.length > 100000) {
                            finalize(() => {
                                SysLogService.info(`[${this.platformName}] 🎯 Successfully intercepted media stream (${(buffer.length / 1024 / 1024).toFixed(2)} MB).`);
                                resolve(buffer);
                            });
                        }
                    } catch (e) {
                        // Body might be unavailable or already consumed
                    }
                }
            };

            page.on('response', handleResponse);
        });
    }

    /**
     * Save buffer to workspace absolute path
     */
    protected saveVideoAsset(buffer: Buffer, manifestId: string): string {
        const videoDir = path.join(process.cwd(), 'workspace', 'videos');
        if (!fs.existsSync(videoDir)) {
            fs.mkdirSync(videoDir, { recursive: true });
        }

        // Ensure unique, clean file name
        const safeId = manifestId.replace(/[^a-zA-Z0-9_-]/g, '');
        const hash = crypto.createHash('md5').update(buffer).digest('hex').substring(0, 6);
        const fileName = `${this.platformName.toLowerCase()}_${safeId}_${hash}.mp4`;
        const filePath = path.join(videoDir, fileName);

        fs.writeFileSync(filePath, buffer);
        SysLogService.info(`[${this.platformName}] 💾 Asset written to disk: ${filePath}`);

        return filePath;
    }

    /**
     * Graceful teardown to prevent memory leaks.
     */
    public async cleanup(): Promise<void> {
        if (this.context) {
            SysLogService.info(`[${this.platformName}] Tearing down Generation Engine...`);
            const context = this.context;
            this.context = null;
            this.page = null;
            await Promise.race([
                context.close().catch(() => undefined),
                new Promise<void>((resolve) => setTimeout(resolve, 15000))
            ]);
        }
    }

    /**
     * Abstract execution interface required by Orchestrators
     */
    public abstract generate(manifestId: string, prompt: string, options?: any): Promise<string>;
}
