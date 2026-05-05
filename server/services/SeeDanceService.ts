import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';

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

    public async generateVideo(
        channelId: string,
        prompt: string,
        mode: SeeDanceMode = 'ai-lab'
    ): Promise<string> {
        const sanitizedPrompt = VideoPromptSanitizer.sanitize(prompt, `seedance:${channelId}`);
        SysLogService.info(`[SeeDance] [${channelId}] Starting ${mode} generation...`);
        SysLogService.info(`[SeeDance] [${channelId}] Prompt: "${sanitizedPrompt.substring(0, 80)}..."`);

        await this.init();
        if (!this.page) throw new Error('[SeeDance] Browser page not initialized');

        try {
            await this.ensureLoggedIn();

            const targetUrl = `${this.BASE_URL}/${mode}`;
            SysLogService.info(`[SeeDance] [${channelId}] Navigating to ${targetUrl}...`);
            await this.page.goto(targetUrl, {
                waitUntil: 'domcontentloaded',
                timeout: 20000
            });
            await this.waitForSettledPage();
            await this.assertModeLanding(mode, targetUrl);

            SysLogService.info(`[SeeDance] [${channelId}] Entering prompt...`);
            await this.inputPrompt(sanitizedPrompt);

            await this.handleCaptcha();
            await this.configureSettings();

            SysLogService.info(`[SeeDance] [${channelId}] Triggering generation...`);
            await this.clickGenerate();

            SysLogService.info(`[SeeDance] [${channelId}] Waiting for generation...`);
            const completed = await this.waitForGeneration(channelId);
            if (!completed) {
                throw new Error('SeeDance video generation timed out');
            }

            SysLogService.info(`[SeeDance] [${channelId}] Downloading generated video...`);
            const outputPath = await this.downloadResult(channelId);
            SysLogService.info(`[SeeDance] [${channelId}] Video ready: ${outputPath}`);
            return outputPath;
        } catch (error: any) {
            SysLogService.error(`[SeeDance] [${channelId}] Generation failed: ${error.message}`);
            try {
                const screenshotPath = path.join(process.cwd(), `seedance_error_${channelId}_${Date.now()}.png`);
                await this.page.screenshot({ path: screenshotPath, fullPage: true });
                SysLogService.info(`[SeeDance] Error screenshot: ${screenshotPath}`);
            } catch {
                // ignore screenshot failures
            }
            throw error;
        }
    }

    private async ensureLoggedIn(): Promise<void> {
        if (!this.page) return;

        await this.page.goto(`${this.BASE_URL}/home`, {
            waitUntil: 'domcontentloaded',
            timeout: 15000
        });
        await this.waitForSettledPage();

        const currentUrl = this.page.url();
        const needsLogin = currentUrl.includes('/login') || await this.safeEvaluate(() => {
            const body = document.body.textContent || '';
            const hasProfile = !!document.querySelector('[class*="avatar"], [class*="user-info"], [class*="profile"]');
            return !hasProfile && (body.includes('登录') || body.includes('sign in') || body.includes('login'));
        }, false);

        if (needsLogin) {
            SysLogService.warn('[SeeDance] Not logged in. Please log in manually via the persistent browser profile first.');
            SysLogService.info('[SeeDance] Run: npx tsx scripts/seedance_login.ts');
            throw new Error('SeeDance requires login. Run login script first to establish session.');
        }

        SysLogService.info('[SeeDance] Already logged in');
    }

    private async assertModeLanding(mode: SeeDanceMode, targetUrl: string): Promise<void> {
        if (!this.page) return;

        const landing = await this.safeEvaluate(() => ({
            url: window.location.href,
            body: (document.body?.innerText || '').slice(0, 4000)
        }), { url: '', body: '' });

        if (landing.url.includes('/home?tab_name=home')) {
            const recovered = await this.tryRecoverGeneratorLanding(mode);
            if (recovered) return;
            throw new Error(`[SeeDance] Direct mode route ${targetUrl} redirected to the XiaoYunQue home workspace. Current product shape no longer exposes ${mode} as a dedicated path.`);
        }

        if (/AI 实验室|选择一个AI助手|开始你的对话/i.test(landing.body)) {
            const recovered = await this.tryRecoverGeneratorLanding(mode);
            if (recovered) return;
            throw new Error(`[SeeDance] Direct mode route ${targetUrl} now lands on the AI assistant directory instead of a dedicated video generator.`);
        }

        if (/全能创作Agent|沉浸式短片|短剧 Agent/i.test(landing.body) && !/生成|创作|下载|导出|视频/i.test(landing.body)) {
            throw new Error(`[SeeDance] Direct mode route ${targetUrl} landed on a generic home/agent surface instead of a video generation workspace.`);
        }
    }

    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;

        const selectors = [
            'textarea[placeholder*="描述" i]',
            'textarea[placeholder*="输入" i]',
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="创作" i]',
            'textarea',
            '[contenteditable="true"]',
            'input[type="text"][placeholder*="描述" i]',
        ];

        for (const selector of selectors) {
            try {
                const el = await this.page.$(selector);
                if (el && await el.isVisible()) {
                    await el.click();
                    if ('fill' in el) {
                        await el.fill('');
                    }
                    await el.type(prompt, { delay: 20 });
                    SysLogService.info(`[SeeDance] Prompt entered via: ${selector}`);
                    return;
                }
            } catch {
                continue;
            }
        }

        await this.page.evaluate((text) => {
            const textarea = Array.from(document.querySelectorAll('textarea')).find((el) => (el as HTMLElement).offsetParent !== null) as HTMLTextAreaElement | undefined;
            if (textarea) {
                textarea.value = text;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                textarea.dispatchEvent(new Event('change', { bubbles: true }));
                return;
            }

            const editable = Array.from(document.querySelectorAll('[contenteditable="true"]')).find((el) => (el as HTMLElement).offsetParent !== null) as HTMLElement | undefined;
            if (editable) {
                editable.textContent = text;
                editable.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }, prompt);
    }

    private async handleCaptcha(): Promise<void> {
        if (!this.page) return;

        const hasCaptcha = await this.safeEvaluate(() => {
            return !!(
                document.querySelector('[class*="captcha"]') ||
                document.querySelector('[class*="verify"]') ||
                document.querySelector('iframe[src*="verify"]')
            );
        }, false);

        if (!hasCaptcha) return;

        SysLogService.warn('[SeeDance] ByteDance captcha detected, waiting for auto-solve...');
        await this.page.waitForTimeout(10000);

        const stillBlocked = await this.safeEvaluate(() => {
            return !!(
                document.querySelector('[class*="captcha"]') ||
                document.querySelector('[class*="verify"]')
            );
        }, false);

        if (stillBlocked) {
            SysLogService.error('[SeeDance] Captcha could not be auto-solved. Manual intervention may be needed.');
        } else {
            SysLogService.info('[SeeDance] Captcha resolved.');
        }
    }

    private async configureSettings(): Promise<void> {
        if (!this.page) return;

        const ratioTexts = ['9:16', '竖屏', 'Portrait', 'Short Video'];
        for (const text of ratioTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    await this.page.waitForTimeout(500);
                    break;
                }
            } catch {
                continue;
            }
        }

        const qualityTexts = ['高清', 'HD', '1080p'];
        for (const text of qualityTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    await this.page.waitForTimeout(500);
                    break;
                }
            } catch {
                continue;
            }
        }
    }

    private async clickGenerate(): Promise<void> {
        if (!this.page) return;

        const buttonTexts = ['生成', '立即生成', '开始生成', '创作', 'Generate', 'Create', 'Start'];
        for (const text of buttonTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    await this.page.waitForTimeout(2000);
                    return;
                }
            } catch {
                continue;
            }
        }

        await this.page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('button[class*="primary"], button[class*="submit"], button[class*="generate"], button[class*="create"]'));
            const btn = btns.find(b => (b as HTMLElement).offsetParent !== null);
            if (btn) (btn as HTMLElement).click();
        });
    }

    private async waitForGeneration(channelId: string, maxWaitMs = 300000): Promise<boolean> {
        if (!this.page) return false;
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.safeEvaluate(() => {
                const body = document.body.textContent || '';

                const videos = document.querySelectorAll('video');
                for (const v of videos) {
                    if (v.src && (v.src.startsWith('http') || v.src.startsWith('blob:'))) {
                        return 'VIDEO_READY';
                    }
                }

                const hasDownload = Array.from(document.querySelectorAll('button, a, [class*="download"]')).find((el) => {
                    if (el instanceof HTMLAnchorElement && el.hasAttribute('download')) return true;
                    const text = (el.textContent || '').toLowerCase();
                    const className = (el.getAttribute('class') || '').toLowerCase();
                    return text.includes('download') || className.includes('download');
                });
                if (hasDownload) return 'DOWNLOAD_READY';

                if (body.match(/生成完成|创作完成|creation complete|video ready|download/i)) {
                    return 'COMPLETED';
                }

                const progressMatch = body.match(/(\d+)\s*%/);
                if (progressMatch) return `PROGRESS:${progressMatch[1]}`;

                if (body.match(/生成中|排队中|处理中|rendering|generating|queued|processing/i)) {
                    return 'GENERATING';
                }

                if (body.match(/失败|错误|error|failed|quota|limit/i)) {
                    return 'ERROR';
                }

                return 'WAITING';
            }, 'WAITING');

            if (status === 'VIDEO_READY' || status === 'DOWNLOAD_READY' || status === 'COMPLETED') {
                SysLogService.info(`[SeeDance] [${channelId}] Video generation complete.`);
                return true;
            }
            if (status === 'ERROR') {
                SysLogService.error(`[SeeDance] [${channelId}] Generation error detected`);
                return false;
            }
            if (status.startsWith('PROGRESS:')) {
                SysLogService.info(`[SeeDance] [${channelId}] Progress: ${status.split(':')[1]}%`);
            } else {
                const elapsed = Math.round((Date.now() - startTime) / 1000);
                SysLogService.info(`[SeeDance] [${channelId}] ${status} (${elapsed}s)`);
            }

            const currentUrl = this.page.url();
            if (!currentUrl.includes('/history') && (Date.now() - startTime) > 10000) {
                try {
                    await this.page.goto(`${this.BASE_URL}/history`, {
                        waitUntil: 'domcontentloaded',
                        timeout: 10000
                    });
                    await this.waitForSettledPage();
                } catch {
                    // stay on current page
                }
            }

            await this.page.waitForTimeout(5000);
        }

        return false;
    }

    private async downloadResult(channelId: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');
        const outputPath = path.join(this.downloadDir, `seedance_${channelId}_${Date.now()}.mp4`);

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

        const videoSrc = await this.safeEvaluate(() => {
            const videos = document.querySelectorAll('video');
            for (const v of videos) {
                if (v.src && v.src.startsWith('http')) return v.src;
                const sources = v.querySelectorAll('source');
                for (const s of sources) {
                    if (s.src && s.src.startsWith('http')) return s.src;
                }
            }
            const xgplayer = (window as any).__xgplayer__;
            if (xgplayer && xgplayer.url) return xgplayer.url;
            return null;
        }, null as string | null);

        if (videoSrc) {
            SysLogService.info(`[SeeDance] Downloading from: ${videoSrc.substring(0, 80)}...`);
            const response = await this.page.request.get(videoSrc);
            const buffer = await response.body();
            fs.writeFileSync(outputPath, buffer);
            SysLogService.info(`[SeeDance] Downloaded: ${outputPath} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return outputPath;
        }

        const blobData = await this.safeEvaluate(async () => {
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
                    } catch {
                        continue;
                    }
                }
            }
            return null;
        }, null as string | null);

        if (blobData) {
            const base64 = blobData.split(',')[1];
            fs.writeFileSync(outputPath, Buffer.from(base64, 'base64'));
            SysLogService.info(`[SeeDance] Downloaded via blob: ${outputPath}`);
            return outputPath;
        }

        throw new Error('Could not download generated video from SeeDance');
    }

    public async cleanup(): Promise<void> {
        if (this.context) {
            await this.context.close();
            this.context = null;
            this.page = null;
            SysLogService.info('[SeeDance] Browser context closed.');
        }
    }

    private async tryRecoverGeneratorLanding(mode: SeeDanceMode): Promise<boolean> {
        if (!this.page) return false;

        const candidateUrl = await this.safeEvaluate((modeName) => {
            const keywords = [String(modeName).toLowerCase(), 'video', 'generate', 'create'];
            const anchors = Array.from(document.querySelectorAll('a[href]'));

            for (const node of anchors) {
                const anchor = node as HTMLAnchorElement;
                const href = (anchor.href || anchor.getAttribute('href') || '').toLowerCase();
                const text = (anchor.textContent || '').toLowerCase();
                if (keywords.some(keyword => href.includes(keyword) || text.includes(keyword))) {
                    return anchor.href || anchor.getAttribute('href');
                }
            }

            return null;
        }, null as string | null, mode);

        if (!candidateUrl) return false;

        const absoluteUrl = candidateUrl.startsWith('http')
            ? candidateUrl
            : new URL(candidateUrl, this.BASE_URL).toString();

        SysLogService.info(`[SeeDance] Recovered generator route: ${absoluteUrl}`);
        await this.page.goto(absoluteUrl, {
            waitUntil: 'domcontentloaded',
            timeout: 20000
        });
        await this.waitForSettledPage();

        return this.safeEvaluate(() => {
            const body = (document.body?.innerText || '').toLowerCase();
            return body.includes('download') || body.includes('generate') || body.includes('video') || !!document.querySelector('textarea, [contenteditable="true"], video');
        }, false);
    }

    private async waitForSettledPage(extraDelayMs = 1500): Promise<void> {
        if (!this.page) return;

        await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
        await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
        await this.page.waitForTimeout(extraDelayMs);
    }

    private async safeEvaluate<T, TArg = void>(fn: (arg: TArg) => T | Promise<T>, fallback: T, arg?: TArg): Promise<T> {
        if (!this.page) return fallback;

        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                return await this.page.evaluate(fn as any, arg as any);
            } catch (error: any) {
                if (!this.isNavigationInterruption(error) || attempt === 2) {
                    throw error;
                }
                SysLogService.warn('[SeeDance] Evaluation interrupted by navigation. Retrying...');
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
