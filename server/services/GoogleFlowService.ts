import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';

/**
 * GoogleFlowService — Real AI video generation via Google Flow (Playwright automation)
 * 
 * Replaces the 3 mock services: VeoService, GeminigenService, GoogleVidsService
 * Uses Veo 3.1 through Google Flow's web UI to generate actual video content.
 * 
 * Google Flow URL: https://labs.google/fx/tools/flow
 * Requires: Google AI Pro or Ultra subscription on the logged-in Google account.
 */
export class GoogleFlowService {
    private context: BrowserContext | null = null;
    private page: Page | null = null;
    private readonly profileDir: string;
    private readonly downloadDir: string;

    constructor() {
        // Reuse the same browser profile as the Google account login
        this.profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_GOOGLE_FLOW');
        this.downloadDir = path.join(process.cwd(), 'downloads', 'flow');
    }

    /**
     * Initialize persistent browser context for Google Flow.
     * Reuses Google login session across runs.
     */
    private async init(): Promise<void> {
        if (this.context && this.page) return;

        // Ensure download directory exists
        if (!fs.existsSync(this.downloadDir)) {
            fs.mkdirSync(this.downloadDir, { recursive: true });
        }

        SysLogService.info('[GoogleFlow] Launching persistent browser context...');
        const fingerprint = StealthProfile.generate('GOOGLE_FLOW');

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
     * Generate a video using Google Flow.
     * 
     * This replaces the entire 3-step pipeline:
     *   VeoService.synthesizeClips() → GeminigenService.compositeScenesAndAudio() → GoogleVidsService.arrangeFinalVideo()
     * 
     * @param channelId - Channel identifier for logging
     * @param prompt - The creative prompt/description for the video
     * @param options - Optional generation parameters
     * @returns Local file path to the downloaded MP4
     */
    public async generateVideo(
        channelId: string,
        prompt: string,
        options: {
            duration?: '5s' | '8s' | '15s';
            aspectRatio?: '16:9' | '9:16' | '1:1';
            style?: string;
        } = {}
    ): Promise<string> {
        const sanitizedPrompt = VideoPromptSanitizer.sanitize(prompt, `googleflow:${channelId}`);
        SysLogService.info(`[GoogleFlow] [${channelId}] Starting video generation...`);
        SysLogService.info(`[GoogleFlow] [${channelId}] Prompt: "${sanitizedPrompt.substring(0, 80)}..."`);

        await this.init();
        if (!this.page) throw new Error('[GoogleFlow] Browser page not initialized');

        try {
            // 1. Navigate to Google Flow
            SysLogService.info(`[GoogleFlow] [${channelId}] Navigating to Google Flow...`);
            await this.page.goto('https://labs.google/fx/tools/flow', {
                waitUntil: 'domcontentloaded',
                timeout: 20000
            });
            await this.waitForSettledPage();

            // Check if logged in (look for user avatar or "Sign in" button)
            const needsLogin = await this.page.evaluate(() => {
                const text = document.body.textContent || '';
                return text.includes('Sign in') || text.includes('Log in');
            });

            if (needsLogin) {
                SysLogService.warn(`[GoogleFlow] [${channelId}] Not logged in. Please log in manually first.`);
                throw new Error('Google Flow requires login. Run login script first.');
            }

            // 2. Create new project or navigate to editor
            SysLogService.info(`[GoogleFlow] [${channelId}] Opening new project...`);
            // Try clicking "Create" or "New Project" button
            const createBtnClicked = await this.tryClickByText(['Create', 'New project', 'Get started', 'Start creating']);
            if (!createBtnClicked) {
                // Fallback: try direct URL to new project
                await this.page.goto('https://labs.google/fx/tools/flow/project/new', {
                    waitUntil: 'domcontentloaded',
                    timeout: 15000
                });
            }
            await this.waitForSettledPage();

            // 3. Input prompt - try multiple selector strategies
            SysLogService.info(`[GoogleFlow] [${channelId}] Inputting creative prompt...`);
            const fullPrompt = this.buildPrompt(sanitizedPrompt, options);
            await this.inputPrompt(fullPrompt);
            await this.page.waitForTimeout(1000);

            // 4. Click Generate button
            SysLogService.info(`[GoogleFlow] [${channelId}] Triggering Veo 3.1 generation...`);
            const generateClicked = await this.tryClickByText([
                'Generate', 'Create video', 'Make video', 'Submit', 'Run'
            ]);
            if (!generateClicked) {
                // Fallback: try common button selectors
                await this.page.evaluate(() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const genBtn = btns.find(b => {
                        const text = b.textContent?.toLowerCase() || '';
                        return text.includes('generate') || text.includes('create') || text.includes('submit');
                    });
                    if (genBtn) genBtn.click();
                });
            }

            // 5. Wait for generation to complete (30-180 seconds typically)
            SysLogService.info(`[GoogleFlow] [${channelId}] Waiting for Veo 3.1 to generate video (this may take 1-3 minutes)...`);
            const generationComplete = await this.waitForGeneration(channelId);
            if (!generationComplete) {
                throw new Error('Video generation timed out after 5 minutes');
            }

            // 6. Download the generated video
            SysLogService.info(`[GoogleFlow] [${channelId}] Generation complete! Downloading MP4...`);
            const downloadPath = await this.downloadVideo(channelId);

            SysLogService.info(`[GoogleFlow] [${channelId}] ✅ Video downloaded: ${downloadPath}`);
            return downloadPath;

        } catch (error: any) {
            SysLogService.error(`[GoogleFlow] [${channelId}] Generation failed: ${error.message}`);
            // Take error screenshot
            try {
                const screenshotPath = path.join(process.cwd(), `flow_error_${channelId}_${Date.now()}.png`);
                await this.page.screenshot({ path: screenshotPath, fullPage: true });
                SysLogService.info(`[GoogleFlow] Error screenshot: ${screenshotPath}`);
            } catch { /* ignore */ }
            throw error;
        }
    }

    /**
     * Build the full prompt with optional style/duration/aspect modifiers
     */
    private buildPrompt(basePrompt: string, options: { duration?: string; aspectRatio?: string; style?: string }): string {
        let prompt = basePrompt;
        if (options.style) prompt = `${options.style} style: ${prompt}`;
        if (options.duration) prompt += ` [Duration: ${options.duration}]`;
        if (options.aspectRatio) prompt += ` [Aspect: ${options.aspectRatio}]`;
        return prompt;
    }

    /**
     * Input the prompt into Google Flow's editor.
     * Tries multiple strategies to find the input field.
     */
    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;

        // Strategy 1: Standard textarea
        const strategies = [
            'textarea',
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="describe" i]',
            '[contenteditable="true"]',
            'input[type="text"][placeholder*="prompt" i]',
            '.prompt-input textarea',
            '[aria-label*="prompt" i]',
            '[aria-label*="describe" i]',
        ];

        for (const selector of strategies) {
            try {
                const el = await this.page.$(selector);
                if (el) {
                    await el.click();
                    await el.fill('');
                    await el.type(prompt, { delay: 20 });
                    SysLogService.info(`[GoogleFlow] Prompt entered via: ${selector}`);
                    return;
                }
            } catch { continue; }
        }

        // Strategy fallback: Find any editable element and type into it
        await this.page.evaluate((text) => {
            const editables = document.querySelectorAll('[contenteditable="true"], textarea');
            if (editables.length > 0) {
                const el = editables[0] as HTMLElement;
                el.focus();
                el.textContent = text;
                el.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }, prompt);
    }

    /**
     * Wait for video generation to complete by polling the UI.
     */
    private async waitForGeneration(channelId: string, maxWaitMs = 300000): Promise<boolean> {
        if (!this.page) return false;
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.safeEvaluate(() => {
                const text = document.body.textContent || '';

                // Check for completion indicators
                if (text.match(/generation complete|video ready|download|export|your video is ready/i)) {
                    return 'DONE';
                }
                // Check for error states
                if (text.match(/generation failed|error occurred|try again/i)) {
                    return 'ERROR';
                }
                // Check for progress indicators
                const progressMatch = text.match(/(\d+)%/);
                if (progressMatch) return `PROGRESS:${progressMatch[1]}`;

                // Check if a video element appeared (generation complete)
                const videos = document.querySelectorAll('video');
                if (videos.length > 0) return 'VIDEO_ELEMENT';

                return 'GENERATING';
            }, 'GENERATING');

            if (status === 'DONE' || status === 'VIDEO_ELEMENT') {
                SysLogService.info(`[GoogleFlow] [${channelId}] ✅ Generation complete!`);
                return true;
            }
            if (status === 'ERROR') {
                SysLogService.error(`[GoogleFlow] [${channelId}] ❌ Generation failed on server side`);
                return false;
            }
            if (status.startsWith('PROGRESS:')) {
                SysLogService.info(`[GoogleFlow] [${channelId}] Generation progress: ${status.split(':')[1]}%`);
            } else {
                SysLogService.info(`[GoogleFlow] [${channelId}] Still generating... (${Math.round((Date.now() - startTime) / 1000)}s)`);
            }

            await this.page.waitForTimeout(5000); // Check every 5 seconds
        }

        SysLogService.warn(`[GoogleFlow] [${channelId}] Generation timed out after ${maxWaitMs / 1000}s`);
        return false;
    }

    /**
     * Download the generated video from Google Flow.
     * Tries export/download buttons, then falls back to intercepting video source.
     */
    private async downloadVideo(channelId: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');

        const outputPath = path.join(this.downloadDir, `flow_${channelId}_${Date.now()}.mp4`);

        // Strategy 1: Click download/export button and intercept the download
        const downloadClicked = await this.tryClickByText([
            'Download', 'Export', 'Save video', 'Download MP4', 'Export MP4'
        ]);

        if (downloadClicked) {
            // Wait for the download event from Playwright
            try {
                const download = await this.page.waitForEvent('download', { timeout: 30000 });
                await download.saveAs(outputPath);
                SysLogService.info(`[GoogleFlow] Downloaded via button: ${outputPath}`);
                return outputPath;
            } catch {
                SysLogService.warn('[GoogleFlow] Download event not captured, trying video source extraction...');
            }
        }

        // Strategy 2: Extract video source URL from <video> element and download it
        const videoSrc = await this.page.evaluate(() => {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                if (v.src && v.src.startsWith('http')) return v.src;
                const sources = v.querySelectorAll('source');
                for (const s of sources) {
                    if (s.src && s.src.startsWith('http')) return s.src;
                }
            }
            return null;
        });

        if (videoSrc) {
            SysLogService.info(`[GoogleFlow] Downloading from video source: ${videoSrc.substring(0, 80)}...`);
            const response = await this.page.request.get(videoSrc);
            const buffer = await response.body();
            fs.writeFileSync(outputPath, buffer);
            SysLogService.info(`[GoogleFlow] Downloaded via source extraction: ${outputPath} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return outputPath;
        }

        // Strategy 3: Use blob URL extraction
        const blobData = await this.page.evaluate(async () => {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                if (v.src && v.src.startsWith('blob:')) {
                    try {
                        const response = await fetch(v.src);
                        const blob = await response.blob();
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
            SysLogService.info(`[GoogleFlow] Downloaded via blob extraction: ${outputPath}`);
            return outputPath;
        }

        throw new Error('Could not download the generated video from Google Flow');
    }

    /**
     * Try clicking a button by its text content. Returns true if successful.
     */
    private async tryClickByText(texts: string[]): Promise<boolean> {
        if (!this.page) return false;

        for (const text of texts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn) {
                    await btn.click();
                    SysLogService.info(`[GoogleFlow] Clicked: "${text}"`);
                    return true;
                }
            } catch { continue; }
        }
        return false;
    }

    /**
     * Cleanup browser context to free resources.
     */
    public async cleanup(): Promise<void> {
        if (this.context) {
            await this.context.close();
            this.context = null;
            this.page = null;
            SysLogService.info('[GoogleFlow] Browser context closed.');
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
                SysLogService.warn('[GoogleFlow] Evaluation interrupted by navigation. Retrying...');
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
