import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import { BaseVideoGenerator } from './BaseVideoGenerator';
import { SysLogService } from '../../services/sysLogService';
import { VideoPromptSanitizer } from '../../services/VideoPromptSanitizer';

import { DflLearningService } from '../../services/dflLearningService';
import { AutoPivotService } from '../../services/autoPivotService';

type CandidateSource = 'dom' | 'download' | 'history' | 'network' | 'blob';
type GeminiGenOptions = {
    aspectRatio?: string;
    duration?: string;
    durationSeconds?: number;
    model?: string;
    recoverOnly?: boolean;
};

export class GeminiGenAdapter extends BaseVideoGenerator {
    private readonly logicalChannelId: string;

    constructor(channelId: string) {
        super('GeminiGen', 'GEMINIGEN');
        this.logicalChannelId = channelId;
    }

    public async generate(manifestId: string, prompt: string, options?: any): Promise<string> {
        // Enforce latest DFL strategy weights and pivot overrides
        const dflContext = DflLearningService.getStrategyContext();
        const pivotRec = AutoPivotService.assessPivot();
        const enrichedPrompt = [
            prompt,
            dflContext,
            pivotRec.shouldPivot ? pivotRec.promptOverride : ''
        ].filter(Boolean).join('\n');

        const sanitizedPrompt = VideoPromptSanitizer.sanitize(enrichedPrompt, `geminigen:${this.logicalChannelId}`);
        SysLogService.info(`[GeminiGen] Starting strict-real web generation for ${manifestId}`);

        await this.init();
        if (!this.page) throw new Error('[GeminiGen] Browser page not initialized.');

        try {
            await this.ensureWorkspaceReady();

            if (options?.recoverOnly) {
                const recovered = await this.tryDownloadFromDom(manifestId) || await this.tryDownloadFromHistory(manifestId);
                if (!recovered) {
                    throw new Error('[GeminiGen] recoverOnly did not find a generated video in DOM or History.');
                }
                const videoFilePath = this.saveVideoAsset(recovered, manifestId);
                SysLogService.info(`[GeminiGen] RECOVERED: ${videoFilePath}`);
                return videoFilePath;
            }

            const generationOptions = this.normalizeOptions(options);
            SysLogService.info(`[GeminiGen] Selecting model: ${generationOptions.model}`);
            await this.selectModel(generationOptions.model || 'veo-3-fast');
            await this.page.keyboard.press('Escape').catch(() => undefined);
            SysLogService.info(`[GeminiGen] Configuring aspect ratio: ${generationOptions.aspectRatio}`);
            await this.configureAspectRatio(generationOptions.aspectRatio || '9:16');
            await this.page.keyboard.press('Escape').catch(() => undefined);
            SysLogService.info('[GeminiGen] Entering prompt.');
            await this.inputPrompt(this.buildGeminiGenShortsPrompt(sanitizedPrompt, generationOptions));
            const networkCapture = this.captureVideoNetworkResponse(this.page, this.resolveTimeout('E2E_GEMINIGEN_INTERCEPT_TIMEOUT_MS', 420000));
            SysLogService.info('[GeminiGen] Triggering generation.');
            await this.triggerGeneration();

            const buffer = await this.resolveGeneratedVideoBuffer(manifestId, networkCapture);
            const videoFilePath = this.saveVideoAsset(buffer, manifestId);
            SysLogService.info(`[GeminiGen] SUCCESS: ${videoFilePath}`);
            return videoFilePath;
        } catch (error: any) {
            await this.captureDiagnostics('GeminiGen_Generation_Failure');
            SysLogService.error(`[GeminiGen] Generation failed: ${error.message}`);
            throw error;
        } finally {
            await this.cleanup();
        }
    }

    private async ensureWorkspaceReady(): Promise<void> {
        if (!this.page) return;

        await this.gotoWorkspaceWithRetry('https://geminigen.ai/veo');
        await this.waitForSettledPage();
        await this.dismissBlockingOverlays();
        await this.openCreatorSurface();
        await this.waitForSettledPage(800);

        let hasPromptInput = await this.page.evaluate(() => {
            return Boolean(document.querySelector('textarea, [contenteditable="true"], input[type="text"]'));
        }).catch(() => false);

        if (!hasPromptInput) {
            SysLogService.warn('[GeminiGen] Input not found after init; attempting page reload.');
            await this.page.reload({ waitUntil: 'networkidle' });
            await this.waitForSettledPage(1500);
            await this.dismissBlockingOverlays();
            await this.openCreatorSurface();
        }

        const state = await this.page.evaluate(`(() => {
            const body = document.body?.innerText || '';
            return {
                url: window.location.href,
                title: document.title,
                hasPromptInput: Boolean(document.querySelector('textarea, [contenteditable="true"], input[type="text"]')),
                needsLogin: /login|sign in|sign up/i.test(body),
                blocked: /captcha|turnstile|cloudflare|verify you are human/i.test(body),
                bodyExcerpt: body.slice(0, 1200)
            };
        })()`) as {
            url: string;
            title: string;
            hasPromptInput: boolean;
            needsLogin: boolean;
            blocked: boolean;
            bodyExcerpt: string;
        };

        if (state.blocked) {
            throw new Error(`[GeminiGen] Human verification gate detected at ${state.url}. Complete the challenge in profile_GEMINIGEN.`);
        }
        if (state.needsLogin && !state.hasPromptInput) {
            throw new Error(`[GeminiGen] Login required at ${state.url}. Run: npx tsx scripts/platform_login.ts geminigen`);
        }
        if (!state.hasPromptInput) {
            throw new Error(`[GeminiGen] Prompt editor not found on ${state.url}. DOM contract changed. Body=${state.bodyExcerpt}`);
        }
    }

    private async gotoWorkspaceWithRetry(url: string): Promise<void> {
        if (!this.page) return;
        const attempts = [
            { waitUntil: 'domcontentloaded' as const, timeout: 60000 },
            { waitUntil: 'commit' as const, timeout: 60000 }
        ];

        let lastError: any = null;
        for (const attempt of attempts) {
            try {
                await this.page.goto(url, attempt);
                return;
            } catch (error: any) {
                lastError = error;
                SysLogService.warn(`[GeminiGen] Workspace navigation attempt failed (${attempt.waitUntil}): ${error.message}`);
                await this.page.waitForTimeout(2500).catch(() => undefined);
            }
        }
        throw lastError;
    }

    private async selectModel(model: string): Promise<void> {
        if (!this.page || !model) return;
        const normalized = String(model).toLowerCase().replace(/[\s_.-]+/g, '');

        const labels: Record<string, RegExp[]> = {
            veo31: [/Veo\s*3\.1\s*Fast/i, /Veo\s*3\.1/i, /Veo/i],
            veo3fast: [/Veo\s*3(?:\.1)?\s*Fast/i, /Veo\s*3\.1/i, /Veo/i],
            veo31fast: [/Veo\s*3\.1\s*Fast/i, /Veo\s*3\.1/i, /Veo/i],
            sora2: [/Sora\s*2/i, /Sora/i],
            grok: [/Grok/i],
        };

        for (const label of labels[normalized] || [new RegExp(String(model).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')]) {
            const clicked = await this.tryClick([
                this.page.getByRole('button', { name: label }).first(),
                this.page.getByRole('tab', { name: label }).first(),
                this.page.getByText(label).first()
            ]);
            if (clicked) {
                SysLogService.info(`[GeminiGen] Model selector matched: ${label}`);
                await this.page.waitForTimeout(1000);
                return;
            }
        }
        SysLogService.warn(`[GeminiGen] Model selector not found for ${model}; keeping current model selection.`);
    }

    private async configureAspectRatio(aspectRatio: string): Promise<void> {
        if (!this.page || !aspectRatio) return;
        const labels = this.aspectLabels(aspectRatio);
        const pattern = /9\s*:\s*16|portrait|vertical|shorts|1080\s*x\s*1920/i;

        const directClicked = await this.tryClick([
            this.page.getByRole('button', { name: new RegExp(aspectRatio.replace(':', '\\s*:\\s*'), 'i') }).first(),
            this.page.getByRole('radio', { name: pattern }).first(),
            this.page.getByRole('menuitem', { name: pattern }).first(),
            this.page.getByText(pattern).first()
        ]);

        let domClicked = directClicked || await this.clickAspectOptionByDom(labels);
        if (!domClicked) {
            const opened = await this.openAspectMenu();
            if (opened) {
                await this.page.waitForTimeout(500);
                domClicked = await this.tryClick([
                    this.page.getByRole('radio', { name: pattern }).first(),
                    this.page.getByRole('menuitem', { name: pattern }).first(),
                    this.page.getByRole('option', { name: pattern }).first(),
                    this.page.getByText(pattern).first()
                ]) || await this.clickAspectOptionByDom(labels);
            }
        }

        const selectChanged = domClicked || await this.setAspectSelectByDom(labels);

        if (selectChanged) {
            SysLogService.info(`[GeminiGen] Aspect ratio selector matched: ${aspectRatio}`);
            await this.page.waitForTimeout(800);
        } else {
            const diagnostic = await this.readAspectDiagnostic();
            SysLogService.warn(`[GeminiGen] Aspect ratio selector not found for ${aspectRatio}; relying on prompt-level vertical constraint. UI=${diagnostic}`);
        }
    }

    private normalizeOptions(options?: GeminiGenOptions): Required<Pick<GeminiGenOptions, 'aspectRatio' | 'duration' | 'durationSeconds' | 'model'>> & GeminiGenOptions {
        return {
            ...options,
            aspectRatio: String(options?.aspectRatio || '9:16'),
            duration: String(options?.duration || '8s'),
            durationSeconds: Number.isFinite(Number(options?.durationSeconds)) ? Number(options?.durationSeconds) : 8,
            model: String(options?.model || process.env.DEFAULT_VIDEO_MODEL || process.env.GEMINIGEN_VIDEO_MODEL || 'veo-3-fast'),
        };
    }

    private buildGeminiGenShortsPrompt(prompt: string, options: GeminiGenOptions): string {
        const aspectRatio = String(options.aspectRatio || '9:16');
        const duration = String(options.duration || `${options.durationSeconds || 8}s`);
        const source = String(prompt || '').trim();
        const prefix = [
            'STRICT OUTPUT REQUIREMENT FOR GEMINIGEN:',
            `Generate a ${duration} YouTube Shorts video in vertical portrait ${aspectRatio}.`,
            'Canvas must be 1080x1920 or equivalent portrait orientation.',
            'Reject landscape/horizontal/widescreen/16:9/square framing. No letterbox bars.',
            'Keep all action centered for mobile viewing from first frame to last frame.',
            ''
        ].join('\n');

        return `${prefix}${source}`.slice(0, 12000);
    }

    private aspectLabels(aspectRatio: string): string[] {
        const labels = [aspectRatio, aspectRatio.replace(':', ' : ')];
        if (aspectRatio.replace(/\s+/g, '') === '9:16') {
            labels.push('9 16', '916', 'Portrait', 'Vertical', 'Shorts', '1080x1920', '1080 x 1920');
        }
        return labels;
    }

    private async openAspectMenu(): Promise<boolean> {
        if (!this.page) return false;
        const menuPattern = /aspect|ratio|size|format|canvas|orientation|portrait|landscape|vertical|16\s*:\s*9|9\s*:\s*16/i;
        return this.tryClick([
            this.page.getByRole('button', { name: /16\s*:\s*9|1\s*:\s*1|4\s*:\s*3/i }).first(),
            this.page.getByText(/16\s*:\s*9/i).first(),
            this.page.getByRole('button', { name: menuPattern }).first(),
            this.page.locator('button, [role="button"], [aria-haspopup="menu"], [aria-haspopup="listbox"]').filter({ hasText: menuPattern }).first(),
            this.page.locator('[class*="aspect" i], [class*="ratio" i], [class*="size" i], [class*="orientation" i]').first()
        ]);
    }

    private async clickAspectOptionByDom(labels: string[]): Promise<boolean> {
        if (!this.page) return false;
        return this.page.evaluate((rawLabels) => {
            const normalizedLabels = rawLabels.map((label) => String(label).toLowerCase().replace(/[\s:_-]+/g, ''));
            const query = [
                'button',
                '[role="button"]',
                '[role="radio"]',
                '[role="menuitem"]',
                '[role="option"]',
                'label',
                'input[type="radio"]',
                'li[role="option"]'
            ].join(',');

            const visible = (element: Element) => {
                const target = element instanceof HTMLInputElement ? element.parentElement || element : element;
                const style = window.getComputedStyle(target);
                const box = target.getBoundingClientRect();
                return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
            };

            const textOf = (element: Element) => String(
                element.textContent
                || element.getAttribute('aria-label')
                || element.getAttribute('title')
                || (element instanceof HTMLInputElement ? element.value : '')
                || ''
            ).toLowerCase().replace(/[\s:_-]+/g, '');

            const candidates = Array.from(document.querySelectorAll(query))
                .filter(visible)
                .filter((element) => {
                    const text = textOf(element);
                    return normalizedLabels.some((label) => text.includes(label));
                });

            for (const element of candidates) {
                const clickable = element.closest('button, [role="button"], [role="radio"], [role="menuitem"], [role="option"], label') || element;
                try {
                    (clickable as HTMLElement).click();
                    return true;
                } catch {
                    // try next candidate
                }
            }
            return false;
        }, labels).then(Boolean).catch(() => false);
    }

    private async setAspectSelectByDom(labels: string[]): Promise<boolean> {
        if (!this.page) return false;
        return this.page.evaluate((rawLabels) => {
            const normalizedLabels = rawLabels.map((label) => String(label).toLowerCase().replace(/[\s:_-]+/g, ''));
            for (const select of Array.from(document.querySelectorAll('select'))) {
                const options = Array.from(select.options);
                const match = options.find((option) => {
                    const text = `${option.textContent || ''} ${option.value || ''}`.toLowerCase().replace(/[\s:_-]+/g, '');
                    return normalizedLabels.some((label) => text.includes(label));
                });
                if (!match) continue;
                select.value = match.value;
                select.dispatchEvent(new Event('input', { bubbles: true }));
                select.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }
            return false;
        }, labels).then(Boolean).catch(() => false);
    }

    private async readAspectDiagnostic(): Promise<string> {
        if (!this.page) return 'NO_PAGE';
        return this.page.evaluate(`(() => {
            const text = Array.from(document.querySelectorAll('button, [role="button"], [role="radio"], [role="option"], select, label'))
                .map((element) => String(element.textContent || element.getAttribute('aria-label') || '').trim())
                .filter(Boolean)
                .join(' | ');
            return text.replace(/\\s+/g, ' ').slice(0, 800);
        })()`).then((value) => String(value || '')).catch(() => '');
    }

    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;
        await this.dismissBlockingOverlays();
        await this.openCreatorSurface();

        const selectors = [
            'textarea[placeholder*="Describe the video" i]',
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="describe" i]',
            'textarea[placeholder*="enter" i]',
            'textarea',
            '[contenteditable="true"]',
            'input[type="text"][placeholder*="prompt" i]',
            'input[type="text"]',
            'div[contenteditable="true"]',
        ];

        // Ensure page is ready
        await this.page.waitForTimeout(2000);
        await this.page.waitForSelector('textarea, div[contenteditable="true"], input', { timeout: 15000 }).catch(() => {
            SysLogService.warn('[GeminiGen] No standard input candidates appeared after 15s.');
        });

        for (const selector of selectors) {
            const locator = this.page.locator(selector).first();
            try {
                if (!(await locator.isVisible({ timeout: 5000 }))) continue;
                await locator.click({ timeout: 5000 });
                await locator.fill('', { timeout: 5000 });
                await locator.type(prompt, { delay: 15, timeout: 30000 });
                SysLogService.info(`[GeminiGen] Prompt entered via ${selector}`);
                return;
            } catch {
                // try next prompt strategy
            }
        }

        if (await this.typePromptViaComposer(prompt)) {
            SysLogService.info('[GeminiGen] Prompt entered via visible composer fallback.');
            return;
        }

        const bodyExcerpt = await this.page.evaluate(() => document.body.innerText.slice(0, 1000)).catch(() => 'N/A');
        throw new Error(`[GeminiGen] No editable prompt field accepted input. Body: ${bodyExcerpt}`);
    }

    private async typePromptViaComposer(prompt: string): Promise<boolean> {
        if (!this.page) return false;

        const clicked = await this.tryClick([
            this.page.getByText(/Describe the video you want to generate/i).first(),
            this.page.locator('[placeholder*="Describe the video" i]').first(),
            this.page.locator('[class*="prompt" i], [class*="composer" i], [class*="input" i]').filter({ hasText: /Describe the video/i }).first()
        ]);
        if (!clicked) return false;

        await this.page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => undefined);
        await this.page.keyboard.insertText(prompt);
        await this.page.waitForTimeout(500);

        return this.page.evaluate((expectedPrefix) => {
            const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
            const activeText = String((active as HTMLInputElement | HTMLTextAreaElement | null)?.value || active?.textContent || '');
            if (activeText.includes(expectedPrefix)) return true;
            const body = document.body?.innerText || '';
            return body.includes(expectedPrefix);
        }, prompt.slice(0, 40)).then(Boolean).catch(() => false);
    }

    private async openCreatorSurface(): Promise<void> {
        if (!this.page) return;
        for (let attempt = 0; attempt < 4; attempt += 1) {
            const hasPromptInput = await this.page.evaluate(() => {
                return Boolean(document.querySelector('textarea, [contenteditable="true"], input[type="text"]'));
            }).catch(() => false);
            if (hasPromptInput) return;

            const clicked = await this.tryClick([
                this.page.getByRole('link', { name: /Studio|Create|Start Creating|Create Your First Content|Veo|Generate|New Video/i }).first(),
                this.page.getByRole('button', { name: /Studio|Create|Start Creating|Create Your First Content|Veo|First Frame|Generate|New Video/i }).first(),
                this.page.getByText(/Start Creating|Create Your First Content|Studio|Veo|Generate|New Video/i).first()
            ]) || await this.page.evaluate(`(() => {
                const pattern = /start creating|create your first content|studio|veo|first frame|generate|new video/i;
                const candidates = Array.from(document.querySelectorAll('a, button, [role="button"], [role="link"], div, span'))
                    .filter((element) => {
                        const text = String(element.textContent || element.getAttribute('aria-label') || '').trim();
                        if (!pattern.test(text)) return false;
                        const style = window.getComputedStyle(element);
                        const box = element.getBoundingClientRect();
                        return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
                    });
                for (const element of candidates) {
                    const clickable = element.closest('a, button, [role="button"], [role="link"]') || element;
                    try {
                        clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                        return true;
                    } catch {
                        // try next candidate
                    }
                }
                return false;
            })()`).then(Boolean).catch(() => false);

            if (!clicked) return;
            await this.page.waitForTimeout(1800);
            await this.dismissBlockingOverlays();
        }
    }

    private async triggerGeneration(): Promise<void> {
        if (!this.page) return;
        await this.dismissBlockingOverlays();

        const clicked = await this.tryClick([
            this.page.getByRole('button', { name: /Generate|Create|Make video|Start|Submit/i }).first(),
            this.page.locator('button[type="submit"]').first(),
            this.page.locator('[class*="generate" i], [class*="submit" i], [class*="primary" i]').first()
        ]);

        const iconSubmitClicked = clicked || await this.page.evaluate(`(() => {
            const prompt = document.querySelector('textarea, [contenteditable="true"], input[type="text"]');
            if (!prompt) return false;
            let root = prompt.closest('form') || prompt.parentElement;
            for (let depth = 0; root && depth < 5; depth += 1) {
                const buttons = Array.from(root.querySelectorAll('button')).filter((button) => {
                    const style = window.getComputedStyle(button);
                    return !button.disabled && style.visibility !== 'hidden' && style.display !== 'none';
                });
                if (buttons.length > 0) {
                    buttons[buttons.length - 1].click();
                    return true;
                }
                root = root.parentElement;
            }
            return false;
        })()`).then(Boolean).catch(() => false);

        if (!iconSubmitClicked) {
            throw new Error('[GeminiGen] Generate button not found.');
        }
        SysLogService.info('[GeminiGen] Generation submitted.');
    }

    private async resolveGeneratedVideoBuffer(manifestId: string, networkCapture: Promise<Buffer | null>): Promise<Buffer> {
        const deadline = Date.now() + this.resolveTimeout('E2E_GEMINIGEN_COMPLETION_TIMEOUT_MS', 900000);
        let lastStatus = 'submitted';
        let readySince: number | null = null;

        while (Date.now() < deadline) {
            const networkBuffer = await Promise.race([
                networkCapture.then((buffer) => ({ buffer })),
                this.sleep(1000).then(() => ({ buffer: null }))
            ]);
            if (networkBuffer.buffer) {
                SysLogService.info('[GeminiGen] Video resolved from network response.');
                return networkBuffer.buffer;
            }

            const directBuffer = await this.tryDownloadFromDom(manifestId);
            if (directBuffer) return directBuffer;

            const status = await this.readGenerationStatus();
            if (status !== lastStatus) {
                lastStatus = status;
                SysLogService.info(`[GeminiGen] Status: ${status}`);
            }
            readySince = status === 'READY' ? readySince ?? Date.now() : null;
            if (/error|failed|quota|limit|credits/i.test(status)) {
                throw new Error(`[GeminiGen] Platform reported generation failure: ${status}`);
            }

            if ((readySince && Date.now() - readySince > 30000) || Date.now() + 90000 > deadline) {
                const historyBuffer = await this.tryDownloadFromHistory(manifestId);
                if (historyBuffer) return historyBuffer;
            }

            await this.sleep(5000);
        }

        throw new Error(`[GeminiGen] Timed out waiting for generated video. Last status=${lastStatus}`);
    }

    private async tryDownloadFromDom(manifestId: string): Promise<Buffer | null> {
        if (!this.page) return null;

        const downloadButton = this.page.getByRole('button', { name: /Download|Export|Save/i }).first();
        if (await downloadButton.isVisible({ timeout: 500 }).catch(() => false)) {
            const downloadPromise = this.page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
            await downloadButton.click().catch(() => undefined);
            const download = await downloadPromise;
            if (download) {
                const tempPath = path.join(process.cwd(), '.runtime', 'geminigen-downloads');
                fs.mkdirSync(tempPath, { recursive: true });
                const outPath = path.join(tempPath, `geminigen_${manifestId}_${Date.now()}.mp4`);
                await download.saveAs(outPath);
                SysLogService.info(`[GeminiGen] Video resolved from download button: ${outPath}`);
                return fs.readFileSync(outPath);
            }
        }

        const candidate = await this.extractMediaCandidate();
        if (!candidate) return null;
        return this.fetchCandidate(candidate.url, candidate.source);
    }

    private async tryDownloadFromHistory(_manifestId: string): Promise<Buffer | null> {
        if (!this.page) return null;

        const currentUrl = this.page.url();
        const historyUrls = [
            'https://geminigen.ai/history',
            'https://geminigen.ai/studio',
            'https://geminigen.ai/veo',
        ];

        for (const url of historyUrls) {
            try {
                await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
                await this.waitForSettledPage(1000);
                const candidate = await this.extractMediaCandidate();
                if (candidate) {
                    SysLogService.info(`[GeminiGen] Video candidate recovered from history page: ${url}`);
                    return await this.fetchCandidate(candidate.url, 'history');
                }
            } catch {
                // try next history surface
            }
        }

        await this.page.goto(currentUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => undefined);
        return null;
    }

    private async extractMediaCandidate(): Promise<{ url: string; source: CandidateSource } | null> {
        if (!this.page) return null;
        return this.page.evaluate(`(() => {
            const absolutize = (value) => {
                if (!value) return '';
                if (value.startsWith('blob:') || value.startsWith('http://') || value.startsWith('https://')) return value;
                try {
                    return new URL(value, window.location.href).href;
                } catch {
                    return '';
                }
            };

            for (const video of Array.from(document.querySelectorAll('video'))) {
                const direct = absolutize(video.currentSrc || video.src);
                if (direct) return { url: direct, source: direct.startsWith('blob:') ? 'blob' : 'dom' };
                const source = video.querySelector('source');
                const nested = absolutize(source?.getAttribute('src') || source?.src);
                if (nested) return { url: nested, source: nested.startsWith('blob:') ? 'blob' : 'dom' };
            }

            for (const link of Array.from(document.querySelectorAll('a[href], [data-url], [data-src]'))) {
                const raw = link.href || link.getAttribute('data-url') || link.getAttribute('data-src');
                const href = absolutize(raw);
                if (/\\.mp4|\\.webm|videoplayback|cdn|video/i.test(href)) {
                    return { url: href, source: 'dom' };
                }
            }
            return null;
        })()`) as Promise<{ url: string; source: CandidateSource } | null>;
    }

    private async fetchCandidate(url: string, source: CandidateSource): Promise<Buffer | null> {
        if (!this.page || !url) return null;

        try {
            if (url.startsWith('blob:')) {
                const payload = await this.page.evaluate(`(async () => {
                    const videoUrl = ${JSON.stringify(url)};
                    const response = await fetch(videoUrl);
                    const blob = await response.blob();
                    const dataUrl = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onerror = () => reject(new Error('Blob read failed'));
                        reader.onloadend = () => resolve(String(reader.result || ''));
                        reader.readAsDataURL(blob);
                    });
                    return dataUrl.split(',')[1] || '';
                })()`) as string;
                const buffer = Buffer.from(payload, 'base64');
                return buffer.length > 100000 ? buffer : null;
            }

            const timeoutMs = this.resolveTimeout('E2E_GEMINIGEN_FETCH_TIMEOUT_MS', 45000);
            const response = await this.page.request.get(url, { timeout: timeoutMs }).catch(() => null);
            if (!response || !response.ok()) return null;
            const buffer = await response.body();
            SysLogService.info(`[GeminiGen] Video resolved from ${source} candidate (${(buffer.length / 1024 / 1024).toFixed(2)} MB).`);
            return buffer.length > 100000 ? buffer : null;
        } catch {
            return null;
        }
    }

    private captureVideoNetworkResponse(page: Page, timeoutMs: number): Promise<Buffer | null> {
        return new Promise((resolve) => {
            let settled = false;
            const finalize = (fn: () => void) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                page.off('response', handleResponse);
                fn();
            };

            const timer = setTimeout(() => {
                finalize(() => {
                    SysLogService.warn('[GeminiGen] Network video response timed out; continuing with DOM/history extraction.');
                    resolve(null);
                });
            }, timeoutMs);

            const handleResponse = async (response: any) => {
                if (settled || response.status() !== 200) return;
                const url = response.url();
                const contentType = String(response.headers()['content-type'] || '');
                if (!/video\/|application\/octet-stream/i.test(contentType) && !/\.mp4|\.webm|videoplayback|cdn|storage/i.test(url)) return;
                try {
                    const buffer = await response.body();
                    if (buffer.length > 100000) finalize(() => resolve(buffer));
                } catch {
                    // response body can be unavailable for streaming responses
                }
            };

            page.on('response', handleResponse);
        });
    }

    private async readGenerationStatus(): Promise<string> {
        if (!this.page) return 'NO_PAGE';
        return this.page.evaluate(`(() => {
            const body = document.body?.innerText || '';
            const progress = body.match(/([0-9]+)\\s*%/);
            if (progress) return 'PROGRESS:' + progress[1] + '%';
            const actionText = Array.from(document.querySelectorAll('button, a, [role="button"]'))
                .map((element) => String(element.innerText || element.textContent || element.getAttribute('aria-label') || '').trim())
                .filter(Boolean)
                .join('\\n');
            if (/download\\s*(video)?|export\\s*(video)?|ready to download|completed/i.test(actionText) || /ready to download|download video|export video|completed/i.test(body)) return 'READY';
            if (/generating|processing|creating|rendering|queued|in queue/i.test(body)) return 'GENERATING';
            const failure = body.match(/(generation failed|failed to generate|render failed|error generating|out of credits|insufficient credits|not enough credits|quota exceeded|daily limit|limit reached|try again later)[\\s\\S]{0,260}/i);
            if (failure) return failure[0].replace(/\\s+/g, ' ').slice(0, 300);
            return 'WAITING';
        })()`).then((value) => String(value)).catch(() => 'WAITING');
    }

    private async tryClick(locators: any[]): Promise<boolean> {
        for (const locator of locators) {
            try {
                if (!(await locator.isVisible({ timeout: 1000 }))) continue;
                await locator.click({ timeout: 2500 });
                return true;
            } catch {
                // try next locator
            }
        }
        return false;
    }

    private async waitForSettledPage(extraDelayMs = 1500): Promise<void> {
        if (!this.page) return;
        await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
        await this.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined);
        await this.page.waitForTimeout(extraDelayMs);
    }

    private async dismissBlockingOverlays(): Promise<void> {
        if (!this.page) return;

        // Dismiss toasts/notifications
        await this.page.evaluate(() => {
            const selectors = ['.toast', '[role="status"]', '.notification', '[id*="toast" i]', '[class*="toast" i]', '.modal-close', '[class*="close-button" i]'];
            selectors.forEach(s => {
                document.querySelectorAll(s).forEach(el => {
                    (el as HTMLElement).style.display = 'none';
                });
            });
        }).catch(() => undefined);

        for (let attempt = 0; attempt < 6; attempt += 1) {
            // [V8.0 Self-Healing] Handle new promotional overlays (e.g., Grok Max combo)
            const promoClosed = await this.page.evaluate(() => {
                // Look for the specific 'X' button in modals that blocks the screen
                const closeCandidates = Array.from(document.querySelectorAll('button'))
                    .filter(b => {
                        const style = window.getComputedStyle(b);
                        const rect = b.getBoundingClientRect();
                        const isSmallSquare = rect.width > 10 && rect.width < 50 && rect.height > 10 && rect.height < 50;
                        const hasXIcon = b.querySelector('svg') || /x/i.test(b.innerText || b.textContent || '');
                        const isPositionedTopRight = rect.top < 200 && rect.right > window.innerWidth - 400;
                        return isSmallSquare && hasXIcon && isPositionedTopRight && style.display !== 'none' && style.visibility !== 'hidden';
                    });
                
                if (closeCandidates.length > 0) {
                    (closeCandidates[0] as HTMLElement).click();
                    return true;
                }
                return false;
            }).catch(() => false);

            if (promoClosed) {
                SysLogService.info('[GeminiGen] Promotional overlay closed via pattern-matched button.');
                await this.page.waitForTimeout(1000);
            }

            const domClicked = await this.page.evaluate(`(() => {
                const pattern = /^(OK|Don't show again|Close|Dismiss|Not now|Skip|Got it)$/i;
                const elements = Array.from(document.querySelectorAll('button, [role="button"], [aria-label]'));
                for (const element of elements) {
                    const label = String(element.innerText || element.textContent || element.getAttribute('aria-label') || '').trim();
                    if (pattern.test(label) || /close/i.test(label)) {
                        element.click();
                        return true;
                    }
                }
                return false;
            })()`).then(Boolean).catch(() => false);
            if (domClicked) {
                await this.page.waitForTimeout(700);
                continue;
            }

            const candidates = [
                this.page.locator('button.rounded-md.p-1\\.5.-my-1').first(), // Specific Grok promo close button
                this.page.getByRole('button', { name: /^OK$/i }).last(),
                this.page.locator('button').filter({ hasText: /^OK$/i }).last(),
                this.page.getByRole('button', { name: /Don.?t show again|Close|Dismiss|Not now|Skip|Got it/i }).last(),
                this.page.locator('button').filter({ hasText: /Don.?t show again|Close|Dismiss|Not now|Skip|Got it/i }).last(),
                this.page.locator('[aria-label*="close" i]').last()
            ];

            let clicked = false;
            for (const locator of candidates) {
                try {
                    if (!(await locator.isVisible({ timeout: 700 }))) continue;
                    await locator.click({ force: true, timeout: 1500 });
                    clicked = true;
                    await this.page.waitForTimeout(700);
                    break;
                } catch {
                    // overlay may disappear between visibility and click
                }
            }
            if (!clicked) return;
        }
    }

    private async captureDiagnostics(label: string): Promise<void> {
        if (!this.page) return;
        const stamp = Date.now();
        await this.page.screenshot({ path: `${label}_${stamp}.png`, fullPage: true }).catch(() => undefined);
        const body = await this.page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
        fs.writeFileSync(`${label}_${stamp}.txt`, body.slice(0, 10000), 'utf8');
    }

    private resolveTimeout(envName: string, fallbackMs: number): number {
        const value = Number(process.env[envName]);
        return Number.isFinite(value) && value > 0 ? value : fallbackMs;
    }

    private sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
