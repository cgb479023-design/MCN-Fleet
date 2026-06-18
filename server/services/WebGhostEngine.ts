import { chromium, type BrowserContext, type Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { config } from '../config';
import { SysLogService } from './sysLogService';
import { CircuitBreaker } from './circuitBreaker';
import { ProxyPool } from '../matrix/ProxyPool';

export abstract class WebGhostEngine {
    protected context: BrowserContext | null = null;
    protected page: Page | null = null;
    protected readonly userDataDir: string;
    protected readonly profileDirName: string;
    protected readonly profileSourceDirName: string | null;
    protected readonly circuitBreaker: CircuitBreaker;
    protected readonly providerName: string;
    protected initPromise: Promise<void> | null = null;
    private usageLock: Promise<any> = Promise.resolve();
    private taskCount: number = 0;
    private readonly MAX_TASKS_PER_CONTEXT = 3;

    constructor(providerName: string, profileDirName?: string, profileSourceDirName?: string | null) {
        this.providerName = providerName;
        this.profileDirName = profileDirName || providerName.toLowerCase();
        this.profileSourceDirName = profileSourceDirName || null;
        this.userDataDir = path.join(process.cwd(), config.playwright.userDataDir, this.profileDirName);
        this.circuitBreaker = new CircuitBreaker();
    }

    private syncProfileFromSourceIfNeeded() {
        // [V10.0 Stabilization] Abandoning direct profile sync.
        // Reusing Firefox profiles in Chromium causes immediate process crashes (exitCode 21).
        // System Edge also proved unstable with persistent contexts on this host.
        // Instead, we use fresh profiles and inject authentication state from .playwright-fleet/cookies.json.
        return;
    }

    private deepCleanupLockedFiles(dir: string) {
        if (!fs.existsSync(dir)) return;
        const lockNames = new Set(['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', 'lock', '.parentlock']);
        try {
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                if (lockNames.has(item)) {
                    try {
                        if (fs.statSync(fullPath).isDirectory()) fs.rmSync(fullPath, { recursive: true, force: true });
                        else fs.unlinkSync(fullPath);
                    } catch {}
                } else if (fs.statSync(fullPath).isDirectory()) {
                    this.deepCleanupLockedFiles(fullPath);
                }
            }
        } catch {}
    }

    protected async init(): Promise<void> {
        if (this.context && this.page && !this.page.isClosed()) return;
        if (this.page?.isClosed()) {
            this.context = null;
            this.page = null;
            this.initPromise = null;
        }
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            SysLogService.info(`[${this.providerName}] Initializing Ghost Fleet Context (Bundled Chromium)...`);

            try {
                this.syncProfileFromSourceIfNeeded();
                
                // Aggressive cleanup before init
                this.deepCleanupLockedFiles(this.userDataDir);
                if (!fs.existsSync(this.userDataDir)) {
                    fs.mkdirSync(this.userDataDir, { recursive: true });
                }

                // Use bundled Chromium (more stable than system Edge for automation)
                process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(process.cwd(), '.playwright-browsers');

                const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

                const proxyPool = new ProxyPool();
                const proxy = proxyPool.getPlaywrightProxy(this.profileDirName);

                const launchOptions: any = {
                    headless: process.env.HEADLESS !== 'false',
                    userAgent,
                    args: [
                        '--no-sandbox',
                        '--disable-setuid-sandbox',
                        '--disable-blink-features=AutomationControlled',
                        '--use-fake-ui-for-media-stream',
                        '--use-fake-device-for-media-stream',
                        '--disable-infobars',
                        '--disable-gpu',
                        '--disable-software-rasterizer',
                        '--disable-dev-shm-usage',
                        '--disable-gpu-sandbox'
                    ],
                    viewport: { width: 1920, height: 1080 }
                };
                if (proxy) launchOptions.proxy = proxy;

                this.context = await chromium.launchPersistentContext(this.userDataDir, launchOptions);

                // Profile-specific or Global Cookie Injection
                const profileCookiesPath = path.join(process.cwd(), '.playwright-fleet', `cookies_${this.profileDirName}.json`);
                const globalCookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
                const cookiesPath = fs.existsSync(profileCookiesPath) ? profileCookiesPath : globalCookiesPath;

                if (fs.existsSync(cookiesPath)) {
                    SysLogService.info(`[${this.providerName}] Injecting session cookies from ${cookiesPath}...`);
                    try {
                        const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
                        await this.context.addCookies(cookies);
                    } catch (err: any) {
                        SysLogService.warn(`[${this.providerName}] Cookie injection failed: ${err.message}`);
                    }
                }

                this.page = await this.context.newPage();
                this.page.setDefaultTimeout(Math.max(config.playwright.timeout, 60000));
                this.page.setDefaultNavigationTimeout(Math.max(config.playwright.navigationTimeout, 90000));

                await this.page.addInitScript(() => {
                    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                });

            } catch (error: any) {
                SysLogService.error(`[${this.providerName}] Failed to initialize Playwright context`, { error: error.message });
                throw error;
            }
        })();

        return this.initPromise;
    }

    private async resetContext(reason: string) {
        SysLogService.warn(`[${this.providerName}] Resetting ghost context: ${reason}`);
        try {
            if (this.context) await this.context.close();
        } catch {
        } finally {
            this.context = null;
            this.page = null;
            this.initPromise = null;
            // [V8.0 Hardened] Trigger Node.js garbage collection if exposed
            if (typeof global !== 'undefined' && (global as any).gc) {
                try { (global as any).gc(); } catch {}
            }
        }
    }

    public async executePrompt(prompt: string): Promise<string> {
        const result = await (this.usageLock = this.usageLock.then(async () => {
            if (this.taskCount >= this.MAX_TASKS_PER_CONTEXT) {
                await this.resetContext('Resource recycling threshold reached');
                this.taskCount = 0;
            }
            return await this.circuitBreaker.execute(
                () => this.executeWithRetry(prompt),
                async () => {
                    SysLogService.warn(`[${this.providerName}] Returning fallback response due to open circuit.`);
                    return JSON.stringify({ error: `Service ${this.providerName} temporarily unavailable. Circuit breaker is open.` });
                }
            );
        }).catch(err => {
            SysLogService.error(`[${this.providerName}] usageLock chain error`, { error: err.message });
            return JSON.stringify({ error: `Internal provider error: ${err.message}` });
        }));
        return result;
    }

    private async executeWithRetry(prompt: string): Promise<string> {
        let attempt = 0;
        while (attempt < config.playwright.maxRetries) {
            try {
                if (!this.context || !this.page || this.page.isClosed()) await this.init();
                SysLogService.info(`[${this.providerName}] Attempt ${attempt + 1}/${config.playwright.maxRetries} - Executing prompt...`);
                const result = await this.interact(prompt);
                this.taskCount++;
                return result;
            } catch (error: any) {
                attempt++;
                SysLogService.error(`[${this.providerName}] Attempt ${attempt} failed`, { error: error.message });
                const msg = String(error?.message || '');
                if (msg.includes('Target page, context or browser has been closed') || msg.includes('has been closed')) {
                    await this.resetContext('browser/page closed unexpectedly');
                }
                if (this.page) {
                    try {
                        const snapshotPath = path.join(process.cwd(), `error_${this.providerName.toLowerCase()}_${attempt}_${Date.now()}.png`);
                        await this.page.screenshot({ path: snapshotPath, fullPage: true });
                        SysLogService.info(`[${this.providerName}] Error snapshot saved to ${snapshotPath}`);
                    } catch {}
                }
                if (attempt >= config.playwright.maxRetries) throw new Error(`[${this.providerName}] Fatal Error after ${config.playwright.maxRetries} attempts: ${error.message}`);
                await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
            }
        }
        throw new Error(`[${this.providerName}] Unreachable code reached.`);
    }

    protected abstract interact(prompt: string): Promise<string>;

    public async cleanup(): Promise<void> {
        if (this.context) {
            SysLogService.info(`[${this.providerName}] Tearing down Ghost Fleet Context...`);
            try {
                await this.context.close();
            } catch (error: any) {
                SysLogService.error(`[${this.providerName}] Error during context cleanup`, { error: error.message });
            } finally {
                this.context = null;
                this.page = null;
            }
        }
    }
}
