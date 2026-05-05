import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';

/**
 * GeminigenVeoService — AI video generation via Geminigen.ai (Veo 3.1 / Sora 2)
 * 
 * Platform: https://geminigen.ai/veo
 * API Base: https://api.geminigen.ai/api
 * Auth: Google OAuth + Supabase session
 * Anti-bot: Cloudflare Turnstile
 * 
 * Strategy: Playwright UI automation for login/Turnstile bypass,
 *           then REST API calls for actual video generation.
 */

interface GenerationTask {
    id: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    videoUrl?: string;
    progress?: number;
}

export class GeminigenVeoService {
    private context: BrowserContext | null = null;
    private page: Page | null = null;
    private readonly profileDir: string;
    private readonly downloadDir: string;
    private readonly API_BASE = 'https://api.geminigen.ai/api';
    private authToken: string | null = null;

    constructor() {
        this.profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN');
        this.downloadDir = path.join(process.cwd(), 'downloads', 'geminigen');
    }

    /**
     * Initialize persistent browser context for Geminigen.
     */
    private async init(): Promise<void> {
        if (this.context && this.page) return;

        if (!fs.existsSync(this.downloadDir)) {
            fs.mkdirSync(this.downloadDir, { recursive: true });
        }

        SysLogService.info('[Geminigen] Launching persistent browser context...');
        const fingerprint = StealthProfile.generate('GEMINIGEN');

        this.context = await chromium.launchPersistentContext(this.profileDir, {
            headless: true,
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            acceptDownloads: true,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--mute-audio'
            ]
        });

        await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
        this.page = await this.context.newPage();
        this.page.setDefaultTimeout(60000);
    }

    /**
     * Generate video using Geminigen's Veo 3.1 engine.
     * 
     * @param channelId - Channel identifier for logging
     * @param prompt - Video description prompt
     * @param model - AI model to use: 'veo3.1' | 'sora2' | 'grok'
     * @returns Local file path to downloaded MP4
     */
    public async generateVideo(
        channelId: string,
        prompt: string,
        model: 'veo3.1' | 'sora2' | 'grok' = 'veo3.1'
    ): Promise<string> {
        const sanitizedPrompt = VideoPromptSanitizer.sanitize(prompt, `geminigen:${channelId}`);
        SysLogService.info(`[Geminigen] [${channelId}] Starting ${model} video generation...`);
        SysLogService.info(`[Geminigen] [${channelId}] Prompt: "${sanitizedPrompt.substring(0, 80)}..."`);

        await this.init();
        if (!this.page) throw new Error('[Geminigen] Browser page not initialized');

        try {
            // 1. Navigate to Geminigen and ensure we're logged in
            await this.ensureLoggedIn();

            // 2. Navigate to the video generation page
            SysLogService.info(`[Geminigen] [${channelId}] Navigating to video generation...`);
            await this.page.goto('https://geminigen.ai/veo', {
                waitUntil: 'domcontentloaded',
                timeout: 20000
            });
            await this.waitForSettledPage();

            // 3. Select the model if multiple options are available
            await this.selectModel(model);

            // 4. Input the prompt
            SysLogService.info(`[Geminigen] [${channelId}] Entering prompt...`);
            await this.inputPrompt(sanitizedPrompt);

            // 5. Handle Cloudflare Turnstile challenge if present
            await this.handleTurnstile();

            // 6. Click Generate
            SysLogService.info(`[Geminigen] [${channelId}] Triggering generation...`);
            await this.clickGenerate();

            // 7. Wait for generation to complete
            SysLogService.info(`[Geminigen] [${channelId}] Waiting for ${model} to generate video (1-5 minutes)...`);
            const completed = await this.waitForGeneration(channelId);
            if (!completed) {
                throw new Error(`Video generation timed out after 5 minutes`);
            }

            // 8. Download the result
            SysLogService.info(`[Geminigen] [${channelId}] Downloading generated video...`);
            const outputPath = await this.downloadResult(channelId);

            SysLogService.info(`[Geminigen] [${channelId}] ✅ Video ready: ${outputPath}`);
            return outputPath;

        } catch (error: any) {
            SysLogService.error(`[Geminigen] [${channelId}] Generation failed: ${error.message}`);
            try {
                const screenshotPath = path.join(process.cwd(), `geminigen_error_${channelId}_${Date.now()}.png`);
                await this.page!.screenshot({ path: screenshotPath, fullPage: true });
                SysLogService.info(`[Geminigen] Error screenshot: ${screenshotPath}`);
            } catch { /* ignore */ }
            throw error;
        }
    }

    /**
     * Ensure we're logged into Geminigen (uses Google OAuth).
     */
    private async ensureLoggedIn(): Promise<void> {
        if (!this.page) return;

        await this.page.goto('https://geminigen.ai/veo', {
            waitUntil: 'domcontentloaded',
            timeout: 15000
        });
        await this.waitForSettledPage();

        // Check if we need to log in
        const loginStatus = await this.page.evaluate(() => {
            const body = document.body.textContent || '';
            // Look for user profile indicators (logged in)
            const hasProfile = document.querySelector('[class*="avatar"], [class*="user"], [class*="profile"]');
            // Look for login/signup buttons
            const hasLoginBtn = body.includes('Sign in') || body.includes('Log in') || body.includes('Google');
            if (hasProfile) return 'logged_in';
            if (hasLoginBtn) return 'needs_login';
            return 'unknown';
        });

        if (loginStatus === 'needs_login') {
            SysLogService.info('[Geminigen] Attempting Google OAuth login...');
            // Click Google sign-in button
            const googleLogin = await this.page.$(
                'button:has-text("Google"), button:has-text("Sign in"), [class*="google"], [data-provider="google"]'
            );
            if (googleLogin) {
                await googleLogin.click();
                await this.waitForSettledPage();
                // Google OAuth popup will use our existing Google session from persistent context
                SysLogService.info('[Geminigen] Google OAuth initiated, waiting for redirect...');
                await this.waitForSettledPage();
            } else {
                SysLogService.warn('[Geminigen] Could not find Google login button');
            }
        } else {
            SysLogService.info('[Geminigen] Already logged in');
        }
    }

    /**
     * Select the AI model (Veo 3.1, Sora 2, or Grok).
     */
    private async selectModel(model: string): Promise<void> {
        if (!this.page) return;

        const modelLabels: Record<string, string[]> = {
            'veo3.1': ['Veo 3.1', 'Veo', 'veo3', 'Veo 3.1 Fast'],
            'sora2': ['Sora 2', 'Sora', 'sora2'],
            'grok': ['Grok', 'grok']
        };

        const labels = modelLabels[model] || [model];
        for (const label of labels) {
            try {
                const btn = await this.page.$(`:text("${label}")`);
                if (btn) {
                    await btn.click();
                    SysLogService.info(`[Geminigen] Selected model: ${label}`);
                    await this.page.waitForTimeout(1000);
                    return;
                }
            } catch { continue; }
        }

        // Fallback: try clicking model selector tabs/dropdown
        await this.page.evaluate((modelName) => {
            const els = document.querySelectorAll('button, [role="tab"], [class*="tab"], [class*="model"]');
            for (const el of els) {
                if (el.textContent?.toLowerCase().includes(modelName.toLowerCase())) {
                    (el as HTMLElement).click();
                    return;
                }
            }
        }, model);
    }

    /**
     * Input the prompt text into the generation form.
     */
    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;

        const selectors = [
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="describe" i]',
            'textarea[placeholder*="Enter" i]',
            'textarea',
            '[contenteditable="true"]',
            'input[type="text"][placeholder*="prompt" i]',
        ];

        for (const selector of selectors) {
            try {
                const el = await this.page.$(selector);
                if (el && await el.isVisible()) {
                    await el.click();
                    await el.fill('');
                    await el.type(prompt, { delay: 15 });
                    SysLogService.info(`[Geminigen] Prompt entered via: ${selector}`);
                    return;
                }
            } catch { continue; }
        }

        // Fallback: type into first visible textarea
        await this.page.evaluate((text) => {
            const textareas = document.querySelectorAll('textarea');
            for (const ta of textareas) {
                if ((ta as HTMLElement).offsetParent !== null) {
                    ta.value = text;
                    ta.dispatchEvent(new Event('input', { bubbles: true }));
                    ta.dispatchEvent(new Event('change', { bubbles: true }));
                    return;
                }
            }
        }, prompt);
    }

    /**
     * Handle Cloudflare Turnstile challenge if present.
     * Turnstile is typically auto-solved in headed mode; in headless we wait for it.
     */
    private async handleTurnstile(): Promise<void> {
        if (!this.page) return;

        const hasTurnstile = await this.page.evaluate(() => {
            return !!document.querySelector('[class*="turnstile"], iframe[src*="turnstile"]');
        });

        if (hasTurnstile) {
            SysLogService.info('[Geminigen] Cloudflare Turnstile detected, waiting for auto-solve...');
            // Turnstile usually auto-resolves in ~2-5 seconds
            await this.page.waitForTimeout(8000);

            // Check if it passed
            const passed = await this.page.evaluate(() => {
                const turnstile = document.querySelector('[class*="turnstile"]');
                if (!turnstile) return true; // Gone = passed
                const text = turnstile.textContent || '';
                return text.includes('Success') || text.includes('✓');
            });

            if (passed) {
                SysLogService.info('[Geminigen] Turnstile challenge passed ✅');
            } else {
                SysLogService.warn('[Geminigen] Turnstile may still be pending...');
                await this.page.waitForTimeout(5000); // Extra wait
            }
        }
    }

    /**
     * Click the Generate/Create button.
     */
    private async clickGenerate(): Promise<void> {
        if (!this.page) return;

        const buttonTexts = ['Generate', 'Create', 'Submit', 'Start', 'Make video', 'Create Video'];
        for (const text of buttonTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    SysLogService.info(`[Geminigen] Clicked: "${text}"`);
                    return;
                }
            } catch { continue; }
        }

        // Fallback: find submit-like button by class/role
        await this.page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('button[type="submit"], button[class*="generate"], button[class*="submit"], button[class*="primary"]'));
            const btn = btns.find(b => (b as HTMLElement).offsetParent !== null);
            if (btn) (btn as HTMLElement).click();
        });
    }

    /**
     * Wait for video generation to complete.
     * Monitors both UI indicators and Supabase realtime events.
     */
    private async waitForGeneration(channelId: string, maxWaitMs = 300000): Promise<boolean> {
        if (!this.page) return false;
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.safeEvaluate(() => {
                const body = document.body.textContent || '';

                // Check for video element (generation complete)
                const videos = document.querySelectorAll('video');
                for (const v of videos) {
                    if (v.src && (v.src.startsWith('http') || v.src.startsWith('blob:'))) {
                        return 'VIDEO_READY';
                    }
                }

                // Check for download button (means video is ready)
                const downloadBtn = Array.from(document.querySelectorAll('button, a, [class*="download"]')).find((el) => {
                    if (el instanceof HTMLAnchorElement && el.hasAttribute('download')) return true;
                    const text = (el.textContent || '').toLowerCase();
                    const className = (el.getAttribute('class') || '').toLowerCase();
                    return text.includes('download') || className.includes('download');
                });
                if (downloadBtn) return 'DOWNLOAD_READY';

                // Check for progress indicators
                const progressMatch = body.match(/(\d+)\s*%/);
                if (progressMatch) return `PROGRESS:${progressMatch[1]}`;

                // Check loading/generating states
                if (body.match(/generating|processing|creating|rendering|queued|in queue/i)) {
                    return 'GENERATING';
                }

                // Check for errors
                if (body.match(/error|failed|quota|limit reached|try again/i)) {
                    return 'ERROR';
                }

                return 'WAITING';
            }, 'WAITING');

            if (status === 'VIDEO_READY' || status === 'DOWNLOAD_READY') {
                SysLogService.info(`[Geminigen] [${channelId}] ✅ Video generation complete!`);
                return true;
            }
            if (status === 'ERROR') {
                SysLogService.error(`[Geminigen] [${channelId}] ❌ Generation error detected`);
                return false;
            }
            if (status.startsWith('PROGRESS:')) {
                SysLogService.info(`[Geminigen] [${channelId}] Progress: ${status.split(':')[1]}%`);
            } else {
                const elapsed = Math.round((Date.now() - startTime) / 1000);
                SysLogService.info(`[Geminigen] [${channelId}] ${status} (${elapsed}s)`);
            }

            await this.page.waitForTimeout(5000);
        }

        return false;
    }

    /**
     * Download the generated video.
     * Tries: download button → video src extraction → blob extraction.
     */
    private async downloadResult(channelId: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');
        const outputPath = path.join(this.downloadDir, `geminigen_${channelId}_${Date.now()}.mp4`);

        // Strategy 1: Click download button
        try {
            const downloadBtn = await this.page.$(
                'button:has-text("Download"), a[download], [class*="download"]:not([class*="icon"])'
            );
            if (downloadBtn) {
                const download = await Promise.race([
                    this.page.waitForEvent('download', { timeout: 15000 }),
                    downloadBtn.click().then(() => null)
                ]);
                if (download && typeof download !== 'undefined' && 'saveAs' in (download as any)) {
                    await (download as any).saveAs(outputPath);
                    SysLogService.info(`[Geminigen] Downloaded via button: ${outputPath}`);
                    return outputPath;
                }
            }
        } catch {
            SysLogService.warn('[Geminigen] Download button approach failed, trying source extraction...');
        }

        // Strategy 2: Extract video source URL
        const videoSrc = await this.page.evaluate(() => {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                if (v.src && v.src.startsWith('http')) return v.src;
                const sources = v.querySelectorAll('source');
                for (const s of sources) {
                    if (s.src && s.src.startsWith('http')) return s.src;
                }
            }
            // Check for video in history/results panel
            const links = document.querySelectorAll('a[href*=".mp4"], a[href*="video"]');
            for (const link of links) {
                const href = (link as HTMLAnchorElement).href;
                if (href && href.includes('.mp4')) return href;
            }
            return null;
        });

        if (videoSrc) {
            SysLogService.info(`[Geminigen] Downloading from: ${videoSrc.substring(0, 80)}...`);
            const response = await this.page.request.get(videoSrc);
            const buffer = await response.body();
            fs.writeFileSync(outputPath, buffer);
            SysLogService.info(`[Geminigen] Downloaded: ${outputPath} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return outputPath;
        }

        // Strategy 3: Blob URL extraction
        const blobData = await this.page.evaluate(async () => {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                if (v.src && v.src.startsWith('blob:')) {
                    try {
                        const resp = await fetch(v.src);
                        const blob = await resp.blob();
                        const reader = new FileReader();
                        return new Promise<string>((resolve) => {
                            reader.onloadend = () => resolve(reader.result as string);
                            reader.readAsDataURL(blob);
                        });
                    } catch { continue; }
                }
            }
            return null;
        });

        if (blobData) {
            const base64 = blobData.split(',')[1];
            fs.writeFileSync(outputPath, Buffer.from(base64, 'base64'));
            SysLogService.info(`[Geminigen] Downloaded via blob: ${outputPath}`);
            return outputPath;
        }

        throw new Error('Could not download generated video from Geminigen');
    }

    /**
     * Cleanup browser context.
     */
    public async cleanup(): Promise<void> {
        if (this.context) {
            await this.context.close();
            this.context = null;
            this.page = null;
            SysLogService.info('[Geminigen] Browser context closed.');
        }
    }

    private async waitForSettledPage(extraDelayMs = 1500): Promise<void> {
        if (!this.page) return;

        await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
        await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
        await this.page.waitForTimeout(extraDelayMs);
    }

    private async safeEvaluate<T>(fn: () => T, fallback: T, retries = 3): Promise<T> {
        if (!this.page) return fallback;

        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                return await this.page.evaluate(fn);
            } catch (error: any) {
                if (!this.isNavigationInterruption(error) || attempt === retries - 1) {
                    throw error;
                }
                SysLogService.warn('[Geminigen] Evaluation interrupted by navigation. Retrying...');
                await this.waitForSettledPage(1000);
            }
        }

        return fallback;
    }

    private isNavigationInterruption(error: any): boolean {
        const message = String(error?.message || error || '');
        return message.includes('Execution context was destroyed') || message.includes('Cannot find context with specified id');
    }
}
