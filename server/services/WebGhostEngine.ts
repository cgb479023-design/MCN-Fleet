import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { config } from '../config';
import { SysLogService } from './sysLogService';
import { CircuitBreaker } from './circuitBreaker';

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

    constructor(providerName: string, profileDirName?: string, profileSourceDirName?: string | null) {
        this.providerName = providerName;
        this.profileDirName = profileDirName || providerName.toLowerCase();
        this.profileSourceDirName = profileSourceDirName || null;
        this.userDataDir = path.join(process.cwd(), config.playwright.userDataDir, this.profileDirName);
        this.circuitBreaker = new CircuitBreaker();
    }

    private syncProfileFromSourceIfNeeded() {
        if (!this.profileSourceDirName || this.profileSourceDirName === this.profileDirName) {
            return;
        }

        const sourceDir = path.join(process.cwd(), config.playwright.userDataDir, this.profileSourceDirName);
        if (!fs.existsSync(sourceDir)) {
            return;
        }

        const markerPath = path.join(this.userDataDir, '.profile-source');
        const currentMarker = fs.existsSync(markerPath) ? fs.readFileSync(markerPath, 'utf-8') : '';
        const desiredMarker = `${this.profileSourceDirName}\n`;
        const forceSync =
            process.env.FORCE_PROFILE_SYNC === 'true' ||
            process.env[`${this.providerName.toUpperCase()}_FORCE_PROFILE_SYNC`] === 'true';
        const shouldSync = forceSync || !fs.existsSync(path.join(this.userDataDir, 'Default')) || currentMarker !== desiredMarker;
        if (!shouldSync) {
            return;
        }

        SysLogService.info(`[${this.providerName}] Syncing browser profile from ${this.profileSourceDirName} -> ${this.profileDirName}`);

        if (fs.existsSync(this.userDataDir)) {
            fs.rmSync(this.userDataDir, { recursive: true, force: true });
        }
        fs.mkdirSync(this.userDataDir, { recursive: true });

        const skipNames = new Set([
            'LOCK',
            'SingletonCookie',
            'SingletonLock',
            'SingletonSocket',
            'Crashpad',
            'GrShaderCache',
            'GraphiteDawnCache',
            'ShaderCache',
            'component_crx_cache',
            'extensions_crx_cache',
            'BrowserMetrics',
            'BrowserMetrics-spare.pma'
        ]);

        fs.cpSync(sourceDir, this.userDataDir, {
            recursive: true,
            force: true,
            filter: (src) => !skipNames.has(path.basename(src))
        });
        fs.writeFileSync(markerPath, desiredMarker, 'utf-8');
    }

    /**
     * Initializes the Playwright context with anti-detection measures.
     * Protected by an initPromise lock to prevent concurrent initialization crashes.
     */
    protected async init(): Promise<void> {
        if (this.context && this.page && !this.page.isClosed()) return;
        if (this.page?.isClosed()) {
            this.context = null;
            this.page = null;
            this.initPromise = null;
        }
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            SysLogService.info(`[${this.providerName}] Initializing Ghost Fleet Context...`);

            try {
                this.syncProfileFromSourceIfNeeded();
                if (!fs.existsSync(this.userDataDir)) {
                    fs.mkdirSync(this.userDataDir, { recursive: true });
                }

                // Force local browser path to override any system-level environment variables
                process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(process.cwd(), '.playwright-browsers');

                this.context = await chromium.launchPersistentContext(this.userDataDir, {
                    headless: process.env.HEADLESS !== 'false',
                    executablePath: fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
                        ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
                        : undefined,
                    args: [
                        '--no-sandbox',
                        '--disable-setuid-sandbox',
                        '--disable-blink-features=AutomationControlled',
                        '--use-fake-ui-for-media-stream',
                        '--use-fake-device-for-media-stream',
                        '--disable-gpu',
                        '--disable-software-rasterizer'
                    ],
                    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                });

                this.page = await this.context.newPage();
                this.page.setDefaultTimeout(config.playwright.timeout);
                this.page.setDefaultNavigationTimeout(config.playwright.navigationTimeout);

                // Stealth Scripts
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
            if (this.context) {
                await this.context.close();
            }
        } catch {
            // ignore cleanup failures during reset
        } finally {
            this.context = null;
            this.page = null;
            this.initPromise = null;
        }
    }

    /**
     * The primary entry point for AI interaction.
     */
    public async executePrompt(prompt: string): Promise<string> {
        // [V8.6 Concurrency Guard] Serialize prompt execution to prevent page state corruption
        const result = await (this.usageLock = this.usageLock.then(async () => {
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
                if (!this.context || !this.page || this.page.isClosed()) {
                    await this.init();
                }
                SysLogService.info(`[${this.providerName}] Attempt ${attempt + 1}/${config.playwright.maxRetries} - Executing prompt...`);
                return await this.interact(prompt);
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
                    } catch (screenshotError: any) {
                        SysLogService.error(`[${this.providerName}] Failed to capture error snapshot`, { error: screenshotError.message });
                    }
                }

                if (attempt >= config.playwright.maxRetries) {
                    throw new Error(`[${this.providerName}] Fatal Error after ${config.playwright.maxRetries} attempts: ${error.message}`);
                }

                const backoffTime = Math.pow(2, attempt) * 1000;
                await new Promise(resolve => setTimeout(resolve, backoffTime));
            }
        }

        throw new Error(`[${this.providerName}] Unreachable code reached.`);
    }

    /**
     * Site-specific interaction logic to be implemented by child classes.
     */
    protected abstract interact(prompt: string): Promise<string>;

    /**
     * Tearing down the context.
     */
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
