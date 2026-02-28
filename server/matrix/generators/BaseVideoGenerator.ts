import { BrowserContext, Page, chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from '../../services/sysLogService';
import { StealthProfile } from '../StealthProfile';
import { ProxyPool } from '../ProxyPool';
import crypto from 'crypto';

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

        if (fs.existsSync(fleetDir)) {
            this.userDataDir = fleetDir;
        } else if (fs.existsSync(fleetPlatformDir)) {
            this.userDataDir = fleetPlatformDir;
        } else {
            this.userDataDir = genDir;
        }
    }

    /**
     * Bootstraps the Playwright stealth engine.
     */
    protected async init(): Promise<void> {
        if (this.context && this.page) return;

        SysLogService.info(`[${this.platformName}] Initializing Generation Engine for profile: ${this.profileId}`);

        if (!fs.existsSync(this.userDataDir)) {
            fs.mkdirSync(this.userDataDir, { recursive: true });
        }

        const fingerprint = StealthProfile.generate(this.profileId);
        const proxy = BaseVideoGenerator.proxyPool.getPlaywrightProxy(this.profileId);

        const launchOptions: any = {
            headless: process.env.HEADLESS !== 'false', // Support manual verification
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

        this.context = await chromium.launchPersistentContext(this.userDataDir, launchOptions);
        await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
        this.page = await this.context.newPage();

        // Generation can take up to 5-10 minutes. Set a generous timeout.
        this.page.setDefaultTimeout(600000);
    }

    /**
     * Intercept logs or network requests to capture Blob/Base64 MP4 streams.
     * This embodies the "Log Interceptor" resilience.
     */
    protected async interceptVideoFile(page: Page, urlPattern: RegExp, timeoutMs: number = 300000): Promise<Buffer> {
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                reject(new Error(`[${this.platformName}] Video interception timed out after ${timeoutMs}ms.`));
            }, timeoutMs);

            const handleResponse = async (response: any) => {
                if (urlPattern.test(response.url()) && response.status() === 200) {
                    try {
                        const buffer = await response.body();
                        // Validate it's actually an MP4 or valid media by length
                        if (buffer.length > 100000) {
                            clearTimeout(timeout);
                            page.off('response', handleResponse);
                            SysLogService.info(`[${this.platformName}] 🎯 Successfully intercepted media stream (${(buffer.length / 1024 / 1024).toFixed(2)} MB).`);
                            resolve(buffer);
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
        const safeId = manifestId.replace(/[^a-zA-Z0-9_\-]/g, '');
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
            await this.context.close();
            this.context = null;
            this.page = null;
        }
    }

    /**
     * Abstract execution interface required by Orchestrators
     */
    public abstract generate(manifestId: string, prompt: string, options?: any): Promise<string>;
}
