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
    protected readonly circuitBreaker: CircuitBreaker;
    protected readonly providerName: string;
    protected initPromise: Promise<void> | null = null;
    private usageLock: Promise<any> = Promise.resolve();

    constructor(providerName: string) {
        this.providerName = providerName;
        this.userDataDir = path.join(process.cwd(), config.playwright.userDataDir, providerName.toLowerCase());
        this.circuitBreaker = new CircuitBreaker();
    }

    /**
     * Initializes the Playwright context with anti-detection measures.
     * Protected by an initPromise lock to prevent concurrent initialization crashes.
     */
    protected async init(): Promise<void> {
        if (this.context && this.page) return;
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            SysLogService.info(`[${this.providerName}] Initializing Ghost Fleet Context...`);

            try {
                if (!fs.existsSync(this.userDataDir)) {
                    fs.mkdirSync(this.userDataDir, { recursive: true });
                }

                // Force local browser path to override any system-level environment variables
                process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(process.cwd(), '.playwright-browsers');

                this.context = await chromium.launchPersistentContext(this.userDataDir, {
                    headless: true,
                    args: [
                        '--no-sandbox',
                        '--disable-setuid-sandbox',
                        '--disable-blink-features=AutomationControlled',
                        '--use-fake-ui-for-media-stream',
                        '--use-fake-device-for-media-stream'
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
        await this.init();

        let attempt = 0;
        while (attempt < config.playwright.maxRetries) {
            try {
                SysLogService.info(`[${this.providerName}] Attempt ${attempt + 1}/${config.playwright.maxRetries} - Executing prompt...`);
                return await this.interact(prompt);
            } catch (error: any) {
                attempt++;
                SysLogService.error(`[${this.providerName}] Attempt ${attempt} failed`, { error: error.message });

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
