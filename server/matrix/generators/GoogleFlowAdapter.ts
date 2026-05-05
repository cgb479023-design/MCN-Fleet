import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import { BaseVideoGenerator } from './BaseVideoGenerator';
import { SysLogService } from '../../services/sysLogService';
import { VideoPromptSanitizer } from '../../services/VideoPromptSanitizer';

type FlowCandidateSource = 'dom' | 'download' | 'network' | 'blob';

export class GoogleFlowAdapter extends BaseVideoGenerator {
    private readonly logicalChannelId: string;

    constructor(channelId: string) {
        super('GoogleFlow', 'GOOGLE_FLOW');
        this.logicalChannelId = channelId;
    }

    protected override resolveExecutablePath(): string | undefined {
        return undefined;
    }

    public async generate(manifestId: string, prompt: string, options?: any): Promise<string> {
        const sanitizedPrompt = VideoPromptSanitizer.sanitize(prompt, `googleflow:${this.logicalChannelId}`);
        const fullPrompt = this.buildPrompt(sanitizedPrompt, options);
        SysLogService.info(`[GoogleFlow] Starting strict-real Flow generation for ${manifestId}`);

        await this.init();
        if (!this.page) throw new Error('[GoogleFlow] Browser page not initialized.');

        try {
            await this.ensureFlowWorkspace();

            if (options?.recoverOnly) {
                const recovered = await this.tryDownloadFromDom(manifestId) || await this.tryDownloadFromProjectHistory(manifestId);
                if (!recovered) {
                    throw new Error('[GoogleFlow] recoverOnly did not find a generated video in current Flow history.');
                }
                const videoFilePath = this.saveVideoAsset(recovered, manifestId);
                SysLogService.info(`[GoogleFlow] RECOVERED: ${videoFilePath}`);
                return videoFilePath;
            }

            await this.openNewProjectIfNeeded();
            await this.selectVideoModelIfNeeded(options?.aspectRatio || '9:16');
            await this.configureAspectRatio(options?.aspectRatio || '9:16');
            await this.inputPrompt(fullPrompt);
            const networkCapture = this.captureVideoNetworkResponse(this.page, this.resolveTimeout('E2E_GOOGLE_FLOW_INTERCEPT_TIMEOUT_MS', 600000));
            await this.triggerGeneration(fullPrompt);

            const buffer = await this.resolveGeneratedVideoBuffer(manifestId, networkCapture);
            const videoFilePath = this.saveVideoAsset(buffer, manifestId);
            SysLogService.info(`[GoogleFlow] SUCCESS: ${videoFilePath}`);
            return videoFilePath;
        } catch (error: any) {
            await this.captureDiagnostics('GoogleFlow_Generation_Failure');
            SysLogService.error(`[GoogleFlow] Generation failed: ${error.message}`);
            throw error;
        } finally {
            await this.cleanup();
        }
    }

    private buildPrompt(prompt: string, options?: any): string {
        const parts = [prompt];
        if (options?.duration) parts.push(`Duration: ${options.duration}`);
        if (options?.aspectRatio) parts.push(`Aspect ratio: ${options.aspectRatio}`);
        if (options?.style) parts.push(`Style: ${options.style}`);
        return parts.join('\n');
    }

    private async ensureFlowWorkspace(): Promise<void> {
        if (!this.page) return;

        await this.page.goto('https://labs.google/fx/tools/flow', { waitUntil: 'domcontentloaded', timeout: 60000 });
        await this.waitForSettledPage();
        await this.waitForFlowShell();
        await this.dismissBlockingOverlays();

        const state = await this.page.evaluate(`(() => {
            const body = document.body?.innerText || '';
            return {
                url: window.location.href,
                title: document.title,
                needsLogin: /sign in|log in|choose an account|use your google account|iniciar sesi|inicia sesi|selecciona una cuenta|correo electr|tel.fono|has olvidado tu correo|登录|登入|选择账号|使用 google 账号/i.test(body) || /accounts\.google\.com/i.test(window.location.href),
                blocked: /not available|unsupported country|permission denied|access denied|waitlist/i.test(body),
                hasFlow: /Flow|Veo|project|create|generate/i.test(body),
                bodyExcerpt: body.slice(0, 1400)
            };
        })()`) as {
            url: string;
            title: string;
            needsLogin: boolean;
            blocked: boolean;
            hasFlow: boolean;
            bodyExcerpt: string;
        };

        if (state.needsLogin) {
            throw new Error(this.formatLoginRequiredError(state.url));
        }
        if (state.blocked) {
            throw new Error(`[GoogleFlow] Flow access blocked or unavailable. Body=${state.bodyExcerpt}`);
        }
        if (!state.hasFlow) {
            throw new Error(`[GoogleFlow] Flow workspace semantics not detected at ${state.url}. Body=${state.bodyExcerpt}`);
        }
    }

    private async openNewProjectIfNeeded(): Promise<void> {
        if (!this.page) return;

        for (let attempt = 0; attempt < 4; attempt += 1) {
            await this.recoverFromFlowErrorPage();
            await this.waitForFlowShell();
            if (await this.hasPromptEditor()) return;

            const clicked = await this.tryClick([
                this.page.locator('button').filter({ hasText: /New project/i }).last(),
                this.page.getByRole('button', { name: /New project|Start creating|Get started/i }).last(),
                this.page.getByText(/New project|Start creating|Get started/i).last(),
            ]) || await this.clickProjectEntryFromDom();

            if (!clicked) {
                await this.page.goto('https://labs.google/fx/tools/flow/project/new', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => undefined);
            }

            await this.waitForSettledPage(3500);
            await this.dismissBlockingOverlays();
            if (await this.hasPromptEditor()) return;
        }

        if (!(await this.hasPromptEditor())) {
            const state = await this.page.evaluate(`(() => {
                const body = document.body?.innerText || '';
                return {
                    url: window.location.href,
                    needsLogin: /sign in|log in|choose an account|use your google account|iniciar sesi|inicia sesi|selecciona una cuenta|correo electr|tel.fono|has olvidado tu correo|登录|登入|选择账号|使用 google 账号/i.test(body) || /accounts\.google\.com/i.test(window.location.href),
                    bodyExcerpt: body.slice(0, 1000)
                };
            })()`) as { url: string; needsLogin: boolean; bodyExcerpt: string };
            if (state.needsLogin) {
                throw new Error(this.formatLoginRequiredError(state.url));
            }
            throw new Error('[GoogleFlow] Could not open a prompt-editable Flow project.');
        }
    }

    private async recoverFromFlowErrorPage(): Promise<void> {
        if (!this.page) return;
        const body = await this.page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
        if (!/Something went wrong|Back to projects/i.test(body)) return;

        SysLogService.warn('[GoogleFlow] Flow project error page detected; returning to projects.');
        const clicked = await this.tryClick([
            this.page.getByRole('button', { name: /Back to projects|Go Back|Back/i }).first(),
            this.page.getByText(/Back to projects|Go Back|Back/i).first()
        ]);
        if (!clicked) {
            await this.page.goto('https://labs.google/fx/tools/flow', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => undefined);
        }
        await this.waitForSettledPage(3000);
    }

    private async waitForFlowShell(timeoutMs = 30000): Promise<void> {
        if (!this.page) return;
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const state = await this.page.evaluate(`(() => {
                const body = document.body?.innerText || '';
                return {
                    hasFlowShell: /Flow|New project|Start creating|What do you want to create|Veo|Video/i.test(body),
                    loadingOnly: /^\\s*Loading/i.test(body) && body.length < 80
                };
            })()`).catch(() => ({ hasFlowShell: false, loadingOnly: true })) as { hasFlowShell: boolean; loadingOnly: boolean };

            if (state.hasFlowShell && !state.loadingOnly) return;
            await this.page.waitForTimeout(1000);
        }
    }

    private async clickProjectEntryFromDom(): Promise<boolean> {
        if (!this.page) return false;
        return this.page.evaluate(`(() => {
            const visible = (element) => {
                const rect = element.getBoundingClientRect();
                const style = window.getComputedStyle(element);
                return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
            };
            const primary = Array.from(document.querySelectorAll('button, [role="button"], a'))
                .filter(visible)
                .filter((element) => /New project|Start creating|Get started/i.test(String(element.innerText || element.textContent || '')));
            const fallback = Array.from(document.querySelectorAll('button, [role="button"], a'))
                .filter(visible)
                .filter((element) => /Start creating|Get started/i.test(String(element.innerText || element.textContent || '')));
            for (const target of primary.concat(fallback)) {
                const clickable = target.closest('button, [role="button"], a') || target;
                clickable.click();
                return true;
            }
            return false;
        })()`).then(Boolean).catch(() => false);
    }

    private formatLoginRequiredError(url: string): string {
        let safeUrl = url;
        try {
            const parsed = new URL(url);
            safeUrl = `${parsed.origin}${parsed.pathname}`;
        } catch {
            safeUrl = url.split('?')[0] || url;
        }
        return `[GoogleFlow] Google OAuth required at ${safeUrl}. Run: npx tsx scripts/platform_login.ts flow`;
    }

    private async hasPromptEditor(): Promise<boolean> {
        if (!this.page) return false;
        const selectors = [
            'textarea',
            '[contenteditable="true"]',
            '[role="textbox"]',
            '[data-placeholder*="create" i]',
            '[data-placeholder*="prompt" i]',
            '.ProseMirror',
            'input[type="text"][placeholder*="prompt" i]',
            '[aria-label*="prompt" i]',
            '[aria-label*="describe" i]',
        ];
        for (const selector of selectors) {
            if (await this.hasVisibleElement(selector, 2000)) return true;
        }
        return false;
    }

    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;
        await this.dismissBlockingOverlays();

        const selectors = [
            'textarea[placeholder*="prompt" i]',
            'textarea[placeholder*="describe" i]',
            'textarea',
            '[contenteditable="true"]',
            '[role="textbox"]',
            '[data-placeholder*="create" i]',
            '[data-placeholder*="prompt" i]',
            '.ProseMirror',
            'input[type="text"][placeholder*="prompt" i]',
            '[aria-label*="prompt" i]',
            '[aria-label*="describe" i]',
        ];

        for (const selector of selectors) {
            const locator = this.page.locator(selector);
            const count = Math.min(await locator.count().catch(() => 0), 10);
            for (let index = 0; index < count; index += 1) {
                const candidate = locator.nth(index);
                try {
                    if (!(await candidate.isVisible({ timeout: 1500 }))) continue;
                    await candidate.click();
                    await this.page.keyboard.press('Control+A');
                    await this.page.keyboard.press('Backspace');
                    await this.page.keyboard.insertText(prompt);
                    await candidate.evaluate((element) => {
                        element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
                    }).catch(() => undefined);
                    await this.page.waitForTimeout(500);
            const accepted = await this.page.locator('body').innerText({ timeout: 3000 })
                        .then((body) => body.includes(prompt.slice(0, Math.min(prompt.length, 40))))
                        .catch(() => false);
                    if (!accepted) continue;
                    SysLogService.info(`[GoogleFlow] Prompt entered via ${selector}[${index}]`);
                    return;
                } catch {
                    // try next prompt candidate
                }
            }
        }

        throw new Error('[GoogleFlow] No editable prompt field accepted input.');
    }

    private async hasVisibleElement(selector: string, timeoutMs: number): Promise<boolean> {
        if (!this.page) return false;
        const locator = this.page.locator(selector);
        const count = Math.min(await locator.count().catch(() => 0), 20);
        const deadline = Date.now() + timeoutMs;
        do {
            for (let index = 0; index < count; index += 1) {
                if (await locator.nth(index).isVisible({ timeout: 100 }).catch(() => false)) return true;
            }
            await this.page.waitForTimeout(200);
        } while (Date.now() < deadline);
        return false;
    }

    private async configureAspectRatio(aspectRatio: string): Promise<void> {
        if (!this.page || !aspectRatio) return;
        const ratioRegex = new RegExp(aspectRatio.replace(':', '\\s*:\\s*'), 'i');
        await this.tryClick([
            this.page.getByRole('button', { name: ratioRegex }).first(),
            this.page.getByText(ratioRegex).first()
        ]);
    }

    private async selectVideoModelIfNeeded(aspectRatio: string): Promise<void> {
        if (!this.page) return;
        const body = await this.page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
        if (/Veo|video/i.test(body) && !/Nano Banana/i.test(body)) return;

        const opened = await this.tryClick([
            this.page.getByText(/Nano Banana|Model|Veo/i).last(),
            this.page.locator('button').filter({ hasText: /Nano Banana|Model|Veo/i }).last()
        ]);
        if (!opened) return;

        await this.page.waitForTimeout(1000);
        const selected = await this.tryClick([
            this.page.getByRole('option', { name: /Veo|Video/i }).first(),
            this.page.getByRole('button', { name: /Veo|Video/i }).first(),
            this.page.getByText(/Veo|Video/i).first()
        ]);
        if (selected) {
            SysLogService.info('[GoogleFlow] Video/Veo model selector matched.');
            await this.page.waitForTimeout(1000);
        }

        if (aspectRatio) {
            const ratioRegex = new RegExp(aspectRatio.replace(':', '\\s*:\\s*'), 'i');
            await this.tryClick([
                this.page.getByRole('button', { name: ratioRegex }).first(),
                this.page.getByText(ratioRegex).first()
            ]);
        }

        await this.page.keyboard.press('Escape').catch(() => undefined);
        await this.page.waitForTimeout(500);
    }

    private async triggerGeneration(expectedPrompt: string): Promise<void> {
        if (!this.page) return;

        const promptPrefix = expectedPrompt.slice(0, Math.min(expectedPrompt.length, 40));
        const hasPrompt = await this.page.locator('body').innerText({ timeout: 3000 })
            .then((body) => body.includes(promptPrefix))
            .catch(() => false);
        if (!hasPrompt) {
            throw new Error('[GoogleFlow] Prompt editor is empty before submission.');
        }

        const clicked = await this.tryClick([
            this.page.locator('button').filter({ hasText: /Create/i }).last(),
            this.page.getByRole('button', { name: /Create/i }).last(),
            this.page.getByRole('button', { name: /Generate|Create video|Make video|Submit|Run/i }).first(),
            this.page.locator('button[type="submit"]').first(),
            this.page.locator('[class*="generate" i], [class*="submit" i]').first()
        ]);

        const iconSubmitClicked = clicked || await this.page.evaluate(`(() => {
            const visible = (button) => {
                const style = window.getComputedStyle(button);
                const rect = button.getBoundingClientRect();
                return !button.disabled && style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
            };
            const labeled = Array.from(document.querySelectorAll('button, [role="button"]')).find((button) => {
                const label = String(button.innerText || button.textContent || button.getAttribute('aria-label') || '').trim();
                return visible(button) && /arrow_forward|Create|Generate|Run/i.test(label);
            });
            if (labeled) {
                labeled.click();
                return true;
            }

            const prompt = document.querySelector('textarea, [contenteditable="true"], input[type="text"], [aria-label*="prompt" i]');
            if (!prompt) return false;
            let root = prompt.closest('form') || prompt.parentElement;
            for (let depth = 0; root && depth < 6; depth += 1) {
                const buttons = Array.from(root.querySelectorAll('button')).filter(visible);
                if (buttons.length > 0) {
                    buttons[buttons.length - 1].click();
                    return true;
                }
                root = root.parentElement;
            }
            return false;
        })()`).then(Boolean).catch(() => false);

        if (!iconSubmitClicked) {
            throw new Error('[GoogleFlow] Generate button not found.');
        }
        SysLogService.info('[GoogleFlow] Generation submitted.');
    }

    private async resolveGeneratedVideoBuffer(manifestId: string, networkCapture: Promise<Buffer | null>): Promise<Buffer> {
        const deadline = Date.now() + this.resolveTimeout('E2E_GOOGLE_FLOW_COMPLETION_TIMEOUT_MS', 900000);
        let lastStatus = 'submitted';
        let idleEditorCount = 0;

        while (Date.now() < deadline) {
            const networkBuffer = await Promise.race([
                networkCapture.then((buffer) => ({ buffer })),
                this.sleep(1000).then(() => ({ buffer: null }))
            ]);
            if (networkBuffer.buffer) {
                SysLogService.info('[GoogleFlow] Video resolved from network response.');
                return networkBuffer.buffer;
            }

            const directBuffer = await this.tryDownloadFromDom(manifestId);
            if (directBuffer) return directBuffer;

            const status = await this.readGenerationStatus();
            if (status !== lastStatus) {
                lastStatus = status;
                SysLogService.info(`[GoogleFlow] Status: ${status}`);
            }
            if (status === 'IDLE_EDITOR') {
                idleEditorCount += 1;
                if (idleEditorCount >= 3) {
                    throw new Error('[GoogleFlow] Generation submission did not start; Flow returned to the idle editor.');
                }
            } else {
                idleEditorCount = 0;
            }
            if (/error|failed|quota|limit|credits|not enough/i.test(status)) {
                throw new Error(`[GoogleFlow] Platform reported generation failure: ${status}`);
            }

            await this.sleep(5000);
        }

        const recovered = await this.tryDownloadFromProjectHistory(manifestId);
        if (recovered) return recovered;

        throw new Error(`[GoogleFlow] Timed out waiting for generated video. Last status=${lastStatus}`);
    }

    private async tryDownloadFromDom(manifestId: string): Promise<Buffer | null> {
        if (!this.page) return null;

        const downloadButton = this.page.getByRole('button', { name: /Download|Export|Save|Download MP4|Export MP4/i }).first();
        if (await downloadButton.isVisible({ timeout: 500 }).catch(() => false)) {
            const downloadPromise = this.page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
            await downloadButton.click().catch(() => undefined);
            const download = await downloadPromise;
            if (download) {
                const tempPath = path.join(process.cwd(), '.runtime', 'google-flow-downloads');
                fs.mkdirSync(tempPath, { recursive: true });
                const outPath = path.join(tempPath, `googleflow_${manifestId}_${Date.now()}.mp4`);
                await download.saveAs(outPath);
                SysLogService.info(`[GoogleFlow] Video resolved from download button: ${outPath}`);
                return fs.readFileSync(outPath);
            }
        }

        const candidate = await this.extractMediaCandidate();
        if (!candidate) return null;
        return this.fetchCandidate(candidate.url, candidate.source);
    }

    private async tryDownloadFromProjectHistory(manifestId: string): Promise<Buffer | null> {
        if (!this.page) return null;

        const deadline = Date.now() + this.resolveTimeout('E2E_GOOGLE_FLOW_HISTORY_RECOVERY_TIMEOUT_MS', 90000);
        await this.page.goto('https://labs.google/fx/tools/flow', { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => undefined);
        await this.waitForSettledPage(2500);
        await this.waitForFlowShell(10000);

        const projectUrls = await this.collectRecentProjectUrls();
        SysLogService.info(`[GoogleFlow] History recovery scanning ${projectUrls.length} recent Flow projects.`);
        for (const projectUrl of projectUrls) {
            if (Date.now() > deadline) break;
            await this.page.goto(projectUrl, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => undefined);
            await this.waitForSettledPage(1500);
            await this.waitForFlowShell(8000);

            const body = await this.page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
            if (/Something went wrong|Back to projects/i.test(body)) continue;

            const recovered = await this.tryDownloadFromDom(manifestId);
            if (recovered) {
                SysLogService.info(`[GoogleFlow] Video recovered from Flow history project: ${projectUrl}`);
                return recovered;
            }
        }
        return null;
    }

    private async collectRecentProjectUrls(): Promise<string[]> {
        if (!this.page) return [];
        return this.page.evaluate(`(() => {
            const urls = [];
            for (const link of Array.from(document.querySelectorAll('a[href*="/fx/tools/flow/project/"]'))) {
                const href = link.href;
                if (href && !urls.includes(href)) urls.push(href);
            }
            return urls.slice(0, 6);
        })()`).catch(() => []) as Promise<string[]>;
    }

    private async extractMediaCandidate(): Promise<{ url: string; source: FlowCandidateSource } | null> {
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
                if (/\\.mp4|\\.webm|videoplayback|googleusercontent|cdn|video/i.test(href)) {
                    return { url: href, source: 'dom' };
                }
            }
            return null;
        })()`) as Promise<{ url: string; source: FlowCandidateSource } | null>;
    }

    private async fetchCandidate(url: string, source: FlowCandidateSource): Promise<Buffer | null> {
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

            const response = await this.page.request.get(url);
            if (!response.ok()) return null;
            const buffer = await response.body();
            SysLogService.info(`[GoogleFlow] Video resolved from ${source} candidate (${(buffer.length / 1024 / 1024).toFixed(2)} MB).`);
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
                    SysLogService.warn('[GoogleFlow] Network video response timed out; continuing with DOM extraction.');
                    resolve(null);
                });
            }, timeoutMs);

            const handleResponse = async (response: any) => {
                if (settled || response.status() !== 200) return;
                const url = response.url();
                const contentType = String(response.headers()['content-type'] || '');
                if (!/video\/|application\/octet-stream/i.test(contentType) && !/\.mp4|\.webm|videoplayback|googleusercontent|cdn|storage/i.test(url)) return;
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
            if (/error|failed|quota|limit|credits|try again/i.test(body)) return body.slice(0, 500);
            const progress = body.match(/([0-9]+)\\s*%/);
            if (progress) return 'PROGRESS:' + progress[1] + '%';
            if (/download|export|save|ready|completed/i.test(body)) return 'READY';
            if (/generating will use/i.test(body)) return 'WAITING';
            if (/Start creating or drop media/i.test(body) && /What do you want to create/i.test(body)) return 'IDLE_EDITOR';
            if (/generating|processing|creating|rendering|queued|in queue/i.test(body.replace(/Start creating or drop media/ig, ''))) return 'GENERATING';
            return 'WAITING';
        })()`).then((value) => String(value)).catch(() => 'WAITING');
    }

    private async tryClick(locators: any[]): Promise<boolean> {
        for (const locator of locators) {
            try {
                if (!(await locator.isVisible({ timeout: 1000 }))) continue;
                await locator.click();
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
        for (let attempt = 0; attempt < 5; attempt += 1) {
            const domClicked = await this.page.evaluate(`(() => {
                const pattern = /^(OK, got it|OK|Accept all|Accept|Close|Dismiss|Not now|Skip)$/i;
                const elements = Array.from(document.querySelectorAll('button, [role="button"], [aria-label]'));
                for (const element of elements) {
                    const label = String(element.innerText || element.textContent || element.getAttribute('aria-label') || '').trim();
                    if (/clear prompt/i.test(label)) continue;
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
                this.page.getByRole('button', { name: /OK, got it|OK|Accept all|Accept|Close|Dismiss|Not now|Skip/i }).last(),
                this.page.locator('button').filter({ hasText: /OK, got it|OK|Accept all|Accept|Close|Dismiss|Not now|Skip/i }).last(),
                this.page.locator('[aria-label*="close" i]').filter({ hasNotText: /Clear prompt/i }).last()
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
