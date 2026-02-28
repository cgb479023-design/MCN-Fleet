import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';

/**
 * SeeDanceService — AI video generation via 即梦 SeeDance 2.0 (ByteDance/剪映)
 * 
 * Platform: https://xyq.jianying.com
 * Parent: ByteDance CapCut / 剪映
 * Security: BDMS (ByteDance Mobile Security) + CSRF + VerifyCenter Captcha
 * 
 * Available generation modes:
 *   - ai-lab: Text-to-Video (core Veo-like AI generation)
 *   - dream-motion: Image-to-Video motion animation
 *   - omni-human: Digital human / avatar video
 *   - image-generation: Text-to-Image
 *   - novel: Novel/story-to-video
 *   - montage: Auto-montage editing
 *   - vids: Full video editor
 * 
 * Auth: Phone/WeChat/Douyin/TikTok account login
 */

type SeeDanceMode = 'ai-lab' | 'dream-motion' | 'omni-human' | 'image-generation' | 'novel';

export class SeeDanceService {
    private context: BrowserContext | null = null;
    private page: Page | null = null;
    private readonly profileDir: string;
    private readonly downloadDir: string;
    private readonly BASE_URL = 'https://xyq.jianying.com';

    constructor() {
        this.profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE');
        this.downloadDir = path.join(process.cwd(), 'downloads', 'seedance');
    }

    /**
     * Initialize persistent browser context for SeeDance.
     */
    private async init(): Promise<void> {
        if (this.context && this.page) return;

        if (!fs.existsSync(this.downloadDir)) {
            fs.mkdirSync(this.downloadDir, { recursive: true });
        }

        SysLogService.info('[SeeDance] Launching persistent browser context...');
        const fingerprint = StealthProfile.generate('SEEDANCE');

        this.context = await chromium.launchPersistentContext(this.profileDir, {
            headless: true,
            viewport: { width: 1440, height: 900 },
            userAgent: fingerprint.userAgent,
            locale: 'zh-CN',
            timezoneId: 'Asia/Shanghai',
            acceptDownloads: true,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--mute-audio',
                '--lang=zh-CN'
            ]
        });

        await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
        this.page = await this.context.newPage();
        this.page.setDefaultTimeout(60000);
    }

    /**
     * Generate video using SeeDance 2.0 (即梦).
     * 
     * @param channelId - Channel identifier for logging
     * @param prompt - Video description prompt (Chinese or English)
     * @param mode - Generation mode: 'ai-lab' | 'dream-motion' | 'omni-human' | 'novel'
     * @returns Local file path to downloaded MP4
     */
    public async generateVideo(
        channelId: string,
        prompt: string,
        mode: SeeDanceMode = 'ai-lab'
    ): Promise<string> {
        SysLogService.info(`[SeeDance] [${channelId}] Starting ${mode} generation...`);
        SysLogService.info(`[SeeDance] [${channelId}] Prompt: "${prompt.substring(0, 80)}..."`);

        await this.init();
        if (!this.page) throw new Error('[SeeDance] Browser page not initialized');

        try {
            // 1. Ensure logged in
            await this.ensureLoggedIn();

            // 2. Navigate to the specific generation mode
            const targetUrl = `${this.BASE_URL}/${mode}`;
            SysLogService.info(`[SeeDance] [${channelId}] Navigating to ${targetUrl}...`);
            await this.page.goto(targetUrl, {
                waitUntil: 'domcontentloaded',
                timeout: 20000
            });
            await this.page.waitForTimeout(3000);

            // 3. Input prompt
            SysLogService.info(`[SeeDance] [${channelId}] Entering prompt...`);
            await this.inputPrompt(prompt);

            // 4. Handle ByteDance captcha if triggered
            await this.handleCaptcha();

            // 5. Configure generation settings (aspect ratio, duration, etc.)
            await this.configureSettings(mode);

            // 6. Click Generate
            SysLogService.info(`[SeeDance] [${channelId}] Triggering generation...`);
            await this.clickGenerate();

            // 7. Wait for generation
            SysLogService.info(`[SeeDance] [${channelId}] Waiting for 即梦 to generate video (1-5 min)...`);
            const completed = await this.waitForGeneration(channelId);
            if (!completed) {
                throw new Error('SeeDance video generation timed out');
            }

            // 8. Download result
            SysLogService.info(`[SeeDance] [${channelId}] Downloading generated video...`);
            const outputPath = await this.downloadResult(channelId);

            SysLogService.info(`[SeeDance] [${channelId}] ✅ Video ready: ${outputPath}`);
            return outputPath;

        } catch (error: any) {
            SysLogService.error(`[SeeDance] [${channelId}] Generation failed: ${error.message}`);
            try {
                const screenshotPath = path.join(process.cwd(), `seedance_error_${channelId}_${Date.now()}.png`);
                await this.page!.screenshot({ path: screenshotPath, fullPage: true });
                SysLogService.info(`[SeeDance] Error screenshot: ${screenshotPath}`);
            } catch { /* ignore */ }
            throw error;
        }
    }

    /**
     * Ensure we're logged into SeeDance (剪映 account system).
     * Supports: Phone, WeChat, Douyin, TikTok login
     */
    private async ensureLoggedIn(): Promise<void> {
        if (!this.page) return;

        await this.page.goto(`${this.BASE_URL}/home`, {
            waitUntil: 'domcontentloaded',
            timeout: 15000
        });
        await this.page.waitForTimeout(3000);

        // Check if redirected to login page
        const currentUrl = this.page.url();
        const needsLogin = currentUrl.includes('/login') || await this.page.evaluate(() => {
            const body = document.body.textContent || '';
            return body.includes('登录') && !document.querySelector('[class*="avatar"], [class*="user-info"]');
        });

        if (needsLogin) {
            SysLogService.warn('[SeeDance] Not logged in. Please log in manually via the persistent browser profile first.');
            SysLogService.info('[SeeDance] Run: npx tsx scripts/seedance_login.ts');
            throw new Error('SeeDance requires login. Run login script first to establish session.');
        }

        SysLogService.info('[SeeDance] ✅ Already logged in');
    }

    /**
     * Input the prompt text.
     * SeeDance uses a textarea or contenteditable prompt area.
     */
    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;

        const selectors = [
            'textarea[placeholder*="描述" i]',
            'textarea[placeholder*="输入" i]',
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="创作" i]',
            'textarea[placeholder*="想要" i]',
            'textarea',
            '[contenteditable="true"]',
            'input[type="text"][placeholder*="描述" i]',
        ];

        for (const selector of selectors) {
            try {
                const el = await this.page.$(selector);
                if (el && await el.isVisible()) {
                    await el.click();
                    await el.fill('');
                    await el.type(prompt, { delay: 20 });
                    SysLogService.info(`[SeeDance] Prompt entered via: ${selector}`);
                    return;
                }
            } catch { continue; }
        }

        // Fallback: Find any visible textarea and input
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
            // Try contenteditable
            const editables = document.querySelectorAll('[contenteditable="true"]');
            for (const el of editables) {
                if ((el as HTMLElement).offsetParent !== null) {
                    (el as HTMLElement).textContent = text;
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    return;
                }
            }
        }, prompt);
    }

    /**
     * Handle ByteDance VerifyCenter captcha if triggered.
     * ByteDance uses TTGCaptcha (slide verify / icon click verify).
     */
    private async handleCaptcha(): Promise<void> {
        if (!this.page) return;

        const hasCaptcha = await this.page.evaluate(() => {
            return !!(
                document.querySelector('[class*="captcha"]') ||
                document.querySelector('[class*="verify"]') ||
                document.querySelector('iframe[src*="verify"]')
            );
        });

        if (hasCaptcha) {
            SysLogService.warn('[SeeDance] ByteDance captcha detected, waiting for auto-solve...');
            // TTGCaptcha slide verification - wait for it to potentially auto-resolve
            await this.page.waitForTimeout(10000);

            const stillBlocked = await this.page.evaluate(() => {
                return !!(
                    document.querySelector('[class*="captcha"]') ||
                    document.querySelector('[class*="verify"]')
                );
            });

            if (stillBlocked) {
                SysLogService.error('[SeeDance] Captcha could not be auto-solved. Manual intervention may be needed.');
            } else {
                SysLogService.info('[SeeDance] Captcha resolved ✅');
            }
        }
    }

    /**
     * Configure generation settings based on mode.
     */
    private async configureSettings(mode: SeeDanceMode): Promise<void> {
        if (!this.page) return;

        // Try to set video aspect ratio to 9:16 (Shorts/TikTok format)
        const ratioTexts = ['9:16', '竖屏', 'Portrait', '短视频'];
        for (const text of ratioTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    SysLogService.info(`[SeeDance] Set aspect ratio: ${text}`);
                    await this.page.waitForTimeout(500);
                    break;
                }
            } catch { continue; }
        }

        // Try to set HD quality if available
        const qualityTexts = ['高清', 'HD', '1080p', '高质量'];
        for (const text of qualityTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    SysLogService.info(`[SeeDance] Set quality: ${text}`);
                    await this.page.waitForTimeout(500);
                    break;
                }
            } catch { continue; }
        }
    }

    /**
     * Click the generate/create button.
     */
    private async clickGenerate(): Promise<void> {
        if (!this.page) return;

        const buttonTexts = [
            '生成', '开始生成', '立即生成', '创作', '开始创作',
            'Generate', 'Create', 'Start', '生成视频'
        ];

        for (const text of buttonTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    SysLogService.info(`[SeeDance] Clicked: "${text}"`);
                    await this.page.waitForTimeout(2000);
                    return;
                }
            } catch { continue; }
        }

        // Fallback: find primary action button
        await this.page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll(
                'button[class*="primary"], button[class*="submit"], button[class*="generate"], button[class*="create"]'
            ));
            const btn = btns.find(b => (b as HTMLElement).offsetParent !== null);
            if (btn) (btn as HTMLElement).click();
        });
    }

    /**
     * Wait for video generation to complete.
     * SeeDance may redirect to /history when generation starts.
     */
    private async waitForGeneration(channelId: string, maxWaitMs = 300000): Promise<boolean> {
        if (!this.page) return false;
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.page.evaluate(() => {
                const body = document.body.textContent || '';

                // Check for video element
                const videos = document.querySelectorAll('video');
                for (const v of videos) {
                    if (v.src && (v.src.startsWith('http') || v.src.startsWith('blob:'))) {
                        return 'VIDEO_READY';
                    }
                }

                // Check for download/save button
                const hasDownload = document.querySelector(
                    'button:has-text("下载"), button:has-text("Download"), [class*="download"], a[download]'
                );
                if (hasDownload) return 'DOWNLOAD_READY';

                // Check for completion text
                if (body.match(/生成完成|生成成功|已完成|视频已|creation complete/i)) {
                    return 'COMPLETED';
                }

                // Check for progress
                const progressMatch = body.match(/(\d+)\s*%/);
                if (progressMatch) return `PROGRESS:${progressMatch[1]}`;

                // Check for queue/generating states
                if (body.match(/生成中|排队中|处理中|rendering|generating|queued|创作中/i)) {
                    return 'GENERATING';
                }

                // Check for errors
                if (body.match(/生成失败|失败|错误|error|failed|额度不足|次数不足/i)) {
                    return 'ERROR';
                }

                return 'WAITING';
            });

            if (status === 'VIDEO_READY' || status === 'DOWNLOAD_READY' || status === 'COMPLETED') {
                SysLogService.info(`[SeeDance] [${channelId}] ✅ Video generation complete!`);
                return true;
            }
            if (status === 'ERROR') {
                SysLogService.error(`[SeeDance] [${channelId}] ❌ Generation error detected`);
                return false;
            }
            if (status.startsWith('PROGRESS:')) {
                SysLogService.info(`[SeeDance] [${channelId}] Progress: ${status.split(':')[1]}%`);
            } else {
                const elapsed = Math.round((Date.now() - startTime) / 1000);
                SysLogService.info(`[SeeDance] [${channelId}] ${status} (${elapsed}s)`);
            }

            // Check if redirected to history page (common for async generation)
            const currentUrl = this.page.url();
            if (!currentUrl.includes('/history') && (Date.now() - startTime) > 10000) {
                // Navigate to history to check for completed videos
                try {
                    await this.page.goto(`${this.BASE_URL}/history`, {
                        waitUntil: 'domcontentloaded',
                        timeout: 10000
                    });
                    await this.page.waitForTimeout(3000);
                } catch { /* stay on current page */ }
            }

            await this.page.waitForTimeout(5000);
        }

        return false;
    }

    /**
     * Download the generated video.
     * Tries: download button → video src → blob → history page extraction.
     */
    private async downloadResult(channelId: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');
        const outputPath = path.join(this.downloadDir, `seedance_${channelId}_${Date.now()}.mp4`);

        // Strategy 1: Click download button
        try {
            const downloadTexts = ['下载', 'Download', '保存', '导出'];
            for (const text of downloadTexts) {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    const [download] = await Promise.all([
                        this.page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
                        btn.click()
                    ]);
                    if (download) {
                        await download.saveAs(outputPath);
                        SysLogService.info(`[SeeDance] Downloaded via button: ${outputPath}`);
                        return outputPath;
                    }
                }
            }
        } catch {
            SysLogService.warn('[SeeDance] Download button approach failed...');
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
            // ByteDance often uses xgplayer, check its internal state
            const xgplayer = (window as any).__xgplayer__;
            if (xgplayer && xgplayer.url) return xgplayer.url;
            return null;
        });

        if (videoSrc) {
            SysLogService.info(`[SeeDance] Downloading from: ${videoSrc.substring(0, 80)}...`);
            const response = await this.page.request.get(videoSrc);
            const buffer = await response.body();
            fs.writeFileSync(outputPath, buffer);
            SysLogService.info(`[SeeDance] Downloaded: ${outputPath} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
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
            SysLogService.info(`[SeeDance] Downloaded via blob: ${outputPath}`);
            return outputPath;
        }

        throw new Error('Could not download generated video from SeeDance');
    }

    /**
     * Cleanup browser context.
     */
    public async cleanup(): Promise<void> {
        if (this.context) {
            await this.context.close();
            this.context = null;
            this.page = null;
            SysLogService.info('[SeeDance] Browser context closed.');
        }
    }
}
