import { BaseVideoGenerator } from './BaseVideoGenerator';
import { SysLogService } from '../../services/sysLogService';
import path from 'path';
import fs from 'fs';

export class XiaoYunQueAdapter extends BaseVideoGenerator {
    private readonly logicalChannelId: string;
    private readonly semanticMaxRetries = 3;

    constructor(channelId: string) {
        super('XiaoYunQue', 'SEEDANCE');
        this.logicalChannelId = channelId;
    }

    public async generate(manifestId: string, prompt: string, options?: any): Promise<string> {
        console.log(`[XiaoYunQue] Starting Video Generation for ${manifestId} (channel ${this.logicalChannelId})`);
        await this.init();

        if (!this.page) throw new Error("Ghost context failed to bind");

        let videoFilePath = '';

        try {
            // 1. Enter portal
            console.log(`[XiaoYunQue] Navigating to home...`);
            await this.navigateToHome();
            if (this.page.url().includes('/login')) {
                throw new Error('XiaoYunQue session not logged in. Please login with profile_SEEDANCE.');
            }

            // 2. Enter the current dedicated Seedance feature workspace first.
            await this.ensureSeedanceFeatureWorkspace();

            // Fallback to the broader workspace bootstrap only if the feature route failed
            // to expose an editor, which happens on occasional product-side redirects.
            if (!(await this.hasPromptEditor())) {
                await this.ensureCreationWorkspace();
            }

            // 3. Switch Mode (best effort, current UI may already be in Agent/Seedance mode)
            console.log(`[XiaoYunQue] Selecting Seedance 2.0 Fast...`);
            await this.trySelectSeedanceMode();
            await this.page.waitForTimeout(1500);

            // 4. Inject Prompt
            console.log(`[XiaoYunQue] Injecting prompt into Seedance editor...`);
            await this.injectPrompt(this.buildVideoPrompt(prompt));

            // 5. Ignition
            console.log(`[XiaoYunQue] Launching Seedance 2.0 Rendering Engine...`);
            const startRegex = new RegExp('\\u5f00\\u59cb\\u521b\\u4f5c|\\u5f00\\u59cb\\u751f\\u6210|\\u5f00\\u59cb');
            await this.semanticClick('Start Creation', [
                { kind: 'role', role: 'button', name: startRegex },
                { kind: 'text', text: startRegex },
                { kind: 'text', text: /生成|创作|开始/i },
                { kind: 'css', selector: 'button[type="submit"]' },
                { kind: 'css', selector: 'button[class*="createButton"]' }
            ]);

            await this.assertGenerationSurface();

            // 6. Network Log Interceptor
            console.log(`[XiaoYunQue] Interceptor active. Monitoring CDN streams...`);
            const videoPattern = /\.mp4(\?.*)?$/i;
            const interceptTimeoutMs = Number(process.env.E2E_SEEDANCE_INTERCEPT_TIMEOUT_MS || '480000');
            try {
                const buffer = await this.interceptVideoFile(this.page, videoPattern, interceptTimeoutMs);
                // 7. Asset Write
                videoFilePath = this.saveVideoAsset(buffer, manifestId);
            } catch (interceptError: any) {
                const interceptMessage = interceptError?.message || 'Unknown interception failure.';
                const fallbackPath = await this.downloadVideoFallback(manifestId);
                if (!fallbackPath) {
                    throw interceptError;
                }
                console.log(`[XiaoYunQue] Primary interception did not finish in time; recovered via result-panel fallback. ${interceptMessage}`);
                videoFilePath = fallbackPath;
            }
            console.log(`[XiaoYunQue] SUCCESS: ${videoFilePath}`);

        } catch (error: any) {
            console.error(`[XiaoYunQue] FATAL: ${error.message}`);
            try {
                const errPath = `error_final_check_${Date.now()}.png`;
                await this.page.screenshot({ path: errPath });
                console.log(`[XiaoYunQue] Error captured at ${errPath}`);
            } catch { /* best-effort error screenshot */ }
            throw error;
        } finally {
            await this.cleanup();
        }

        return videoFilePath;
    }

    private async navigateToHome(): Promise<void> {
        if (!this.page) throw new Error('Home navigation requires active page.');

        const targets = [
            'https://xyq.jianying.com/home?tab_name=home&source=home&mode=create&feature=seedance2.0',
            'https://xyq.jianying.com/home?tab_name=home',
            'https://xyq.jianying.com/home'
        ];

        let lastError: any = null;
        for (const url of targets) {
            try {
                await this.navigateWithSemanticReady(url);
                return;
            } catch (error: any) {
                lastError = error;
            }
        }

        throw lastError || new Error('[XiaoYunQue] Home navigation failed.');
    }

    private async ensureCreationWorkspace(): Promise<void> {
        if (!this.page) throw new Error('Workspace bootstrap requires active page.');

        if (await this.hasPromptEditor()) {
            console.log('[XiaoYunQue] Home workspace editor detected.');
            return;
        }

        console.log('[XiaoYunQue] Entering Dedicated Studio...');
        const newBtnRegex = new RegExp('\\u65b0\\u5efa|\\u521b\\u5efa|\\u521b\\u4f5c');
        try {
            await this.semanticClick('New Creation Button', [
                { kind: 'role', role: 'button', name: newBtnRegex },
                { kind: 'text', text: newBtnRegex },
                { kind: 'css', selector: '[data-testid="new-creation-btn"]' }
            ]);
            await this.page.waitForTimeout(4000);
        } catch {
            // continue to feature-card fallback
        }

        if (await this.hasPromptEditor()) {
            return;
        }

        const featureRegex = /Seedance\s*2\.0|首发试用|Agent 模式/i;
        try {
            await this.semanticClick('Seedance Feature Entry', [
                { kind: 'text', text: featureRegex },
                { kind: 'css', selector: 'button[class*="featureCard"]' }
            ]);
            await this.page.waitForTimeout(5000);
        } catch {
            // fall through to final validation
        }

        if (!(await this.hasPromptEditor())) {
            await this.captureSemanticDiagnostics('Workspace_Bootstrap');
            throw new Error('[XiaoYunQue] Could not reach a prompt-editable Seedance workspace.');
        }
    }

    private async ensureSeedanceFeatureWorkspace(): Promise<void> {
        if (!this.page) return;

        const featureRoute = 'https://xyq.jianying.com/home?tab_name=home&source=home&mode=create&feature=seedance2.0';
        if (!this.page.url().includes('feature=seedance2.0')) {
            await this.navigateWithSemanticReady(featureRoute);
        }

        if (!(await this.hasPromptEditor())) {
            await this.captureSemanticDiagnostics('Seedance_Feature_Workspace');
            throw new Error('[XiaoYunQue] Seedance feature workspace did not expose a prompt editor.');
        }

        console.log('[XiaoYunQue] Seedance feature workspace ready.');
    }

    private async navigateWithSemanticReady(url: string): Promise<void> {
        if (!this.page) throw new Error('Semantic navigation requires active page.');

        await this.page.goto(url, { waitUntil: 'commit', timeout: 45000 });
        await this.page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => null);

        const readyLocators = [
            this.page.locator('.tiptap.ProseMirror').first(),
            this.page.locator('.editorContent-epWcpc .ProseMirror').first(),
            this.page.locator('[contenteditable="true"]').first(),
            this.page.locator('textarea').first(),
            this.page.getByText(/Seedance\s*2\.0|新对话|资产库|历史记录|沉浸式短片|全能创作Agent/i).first()
        ];

        let ready = false;
        for (const locator of readyLocators) {
            try {
                await locator.waitFor({ state: 'visible', timeout: 4000 });
                ready = true;
                break;
            } catch {
                // Try the next semantic anchor.
            }
        }

        if (!ready) {
            const bodyText = await this.page.locator('body').innerText().catch(() => '');
            const currentUrl = this.page.url();
            const hasSemanticBody = /Seedance\s*2\.0|Seedance2\.0|新对话|资产库|历史记录|沉浸式短片|全能创作Agent|feature=seedance2\.0|tab_name=home|tab_name=integrated-agent/i.test(`${currentUrl}\n${bodyText}`);
            const looksLikeHomeShell = /xyq\.jianying\.com\/home/i.test(currentUrl) && bodyText.trim().length > 20 && !/login|登录/i.test(bodyText);
            if (!hasSemanticBody) {
                if (!looksLikeHomeShell) {
                    throw new Error(`[XiaoYunQue] Navigation reached ${this.page.url()} but no Seedance home semantics became visible.`);
                }
                console.warn(`[XiaoYunQue] Home shell loaded without stable Seedance semantics at ${currentUrl}; continuing to workspace bootstrap.`);
            }
        }

        await this.page.waitForTimeout(2500);
    }

    private async hasPromptEditor(): Promise<boolean> {
        if (!this.page) return false;

        const selectors = [
            '.tiptap.ProseMirror',
            '.editorContent-epWcpc .ProseMirror',
            '[contenteditable="true"]',
            'textarea'
        ];

        for (const selector of selectors) {
            try {
                const locator = this.page.locator(selector).first();
                if (await locator.isVisible({ timeout: 1500 })) {
                    return true;
                }
            } catch {
                // continue probing
            }
        }

        return false;
    }

    private async injectPrompt(prompt: string): Promise<void> {
        if (!this.page) throw new Error('Prompt injection requires active page.');

        const selector = await this.resolvePromptSelector();
        if (!selector) {
            await this.captureSemanticDiagnostics('Prompt_Input');
            throw new Error('[XiaoYunQue] No prompt editor selector resolved.');
        }

        const locator = this.page.locator(selector).first();
        await locator.click();

        try {
            await locator.evaluate((el, value) => {
                const editor = el as HTMLElement | HTMLTextAreaElement | HTMLInputElement;
                editor.focus();

                if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
                    editor.value = '';
                    editor.dispatchEvent(new Event('input', { bubbles: true }));
                    editor.value = value;
                    editor.dispatchEvent(new Event('input', { bubbles: true }));
                    editor.dispatchEvent(new Event('change', { bubbles: true }));
                    return;
                }

                editor.textContent = '';
                editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
                editor.textContent = value;
                editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
            }, prompt);
        } catch (error: any) {
            await this.captureSemanticDiagnostics('Prompt_Input');
            throw new Error(`[XiaoYunQue] Prompt injection failed via ${selector}: ${error.message}`);
        }
    }

    private buildVideoPrompt(prompt: string): string {
        return [
            '这是一个短视频生成任务，不是图片生成任务。',
            '请直接生成 9:16 竖屏、时长 5 到 10 秒的视频。',
            '不要生成静态图片，不要只返回图片方案，不要转成图片创作任务。',
            '请保留高饱和度、电影感、动态镜头和连续动作。',
            prompt
        ].join(' ');
    }

    private async resolvePromptSelector(): Promise<string | null> {
        if (!this.page) return null;

        const selectors = [
            '.tiptap.ProseMirror',
            '.editorContent-epWcpc .ProseMirror',
            '[contenteditable="true"]',
            'textarea'
        ];

        for (const selector of selectors) {
            try {
                const locator = this.page.locator(selector).first();
                if (await locator.isVisible({ timeout: 1500 })) {
                    return selector;
                }
            } catch {
                // continue probing
            }
        }

        return null;
    }

    private async trySelectSeedanceMode(): Promise<void> {
        if (!this.page) return;

        try {
            const modeTrigger = this.page.locator('.mode-selector').first();
            if (!(await modeTrigger.isVisible({ timeout: 1500 }))) {
                console.warn('[XiaoYunQue] Dedicated mode selector not present; keeping current workspace mode.');
                return;
            }

            await modeTrigger.click();
            await this.page.waitForTimeout(800);
            await this.semanticClick('Seedance 2.0 Fast Mode', [
                { kind: 'role', role: 'button', name: /2\.0\s*Fast|2\.0/i },
                { kind: 'text', text: /2\.0\s*Fast|2\.0/i },
                { kind: 'css', selector: '.mode-selector' }
            ]);

            if (!(await this.hasPromptEditor())) {
                throw new Error('Mode switch caused prompt editor to disappear.');
            }

            console.log('[XiaoYunQue] Mode 2.0 Fast selected.');
        } catch (error: any) {
            console.warn(`[XiaoYunQue] Mode selector not available or unsafe to use; continuing with current workspace mode. ${error.message}`);
        }
    }

    private async selectCreationMode(): Promise<void> {
        if (!this.page) return;

        const currentModeText = await this.page.locator('.selectedTag-v42yL2').first().textContent().catch(() => '');
        if ((currentModeText || '').includes('沉浸式短片')) {
            console.log('[XiaoYunQue] Creation mode already set to immersive short video.');
            return;
        }

        try {
            await this.page.locator('.selectedTag-v42yL2, .configButtons-ej1fNL').first().click();
            await this.page.waitForTimeout(1000);
            await this.semanticClick('Creation Mode: Immersive Short Video', [
                { kind: 'text', text: /沉浸式短片/i },
                { kind: 'css', selector: '.dropdownItem-WxPmTi' }
            ]);
            await this.page.waitForTimeout(1500);
            console.log('[XiaoYunQue] Switched creation mode to immersive short video.');
        } catch (error: any) {
            await this.captureSemanticDiagnostics('Creation_Mode');
            throw new Error(`[XiaoYunQue] Failed to switch creation mode: ${error.message}`);
        }
    }

    private async startFreshConversation(): Promise<void> {
        if (!this.page) return;

        try {
            await this.semanticClick('New Conversation', [
                { kind: 'text', text: /新对话/i },
                { kind: 'css', selector: 'button.newChatBtn-OHMqsd' }
            ]);
            await this.page.waitForTimeout(2500);
            console.log('[XiaoYunQue] Started a fresh conversation in the selected mode.');
        } catch (error: any) {
            console.warn(`[XiaoYunQue] Fresh conversation trigger unavailable; continuing in current thread. ${error.message}`);
        }
    }

    private async assertGenerationSurface(): Promise<void> {
        if (!this.page) return;

        let imageRouteCorrectionAttempts = 0;
        const startedAt = Date.now();
        while (Date.now() - startedAt < 180000) {
            const state = await this.inspectGenerationSurface();

            if (state === 'generating' || state === 'download-ready' || state === 'video-ready') {
                console.log(`[XiaoYunQue] Generation surface confirmed: ${state}`);
                return;
            }

            if (state === 'agent-tool-route') {
                // The current product shape often routes through integrated-agent before the
                // actual Seedance job starts. Keep waiting unless it drifts into image work.
                await this.page.waitForTimeout(2000);
                continue;
            }

            if (state === 'integrated-agent-chat-route') {
                await this.captureSemanticDiagnostics('Wrong_Integrated_Agent_Route');
                throw new Error('[XiaoYunQue] Clicked into the integrated-agent chat surface instead of a video generation canvas.');
            }

            if (state === 'agent-chat-surface') {
                await this.captureSemanticDiagnostics('Wrong_Generation_Surface');
                throw new Error('[XiaoYunQue] Clicked into the generic Agent chat surface instead of a video generation canvas.');
            }

            if (state === 'image-task') {
                if (imageRouteCorrectionAttempts < 1) {
                    imageRouteCorrectionAttempts += 1;
                    console.warn('[XiaoYunQue] Integrated Agent drifted into image generation. Sending corrective video instruction...');
                    await this.sendIntegratedAgentCorrection();
                    await this.page.waitForTimeout(5000);
                    continue;
                }

                await this.captureSemanticDiagnostics('Wrong_Task_Type');
                throw new Error('[XiaoYunQue] Integrated Agent kept routing the request to image generation even after a corrective video instruction.');
            }

            await this.page.waitForTimeout(1500);
        }

        await this.captureSemanticDiagnostics('Generation_Surface_Timeout');
        throw new Error('[XiaoYunQue] Timed out while waiting for the generation surface to resolve into a video workflow.');
    }

    private async inspectGenerationSurface(): Promise<
        'agent-chat-surface' |
        'agent-tool-route' |
        'download-ready' |
        'generating' |
        'image-task' |
        'integrated-agent-chat-route' |
        'unknown' |
        'video-ready'
    > {
        if (!this.page) return 'unknown';

        return this.page.evaluate(() => {
            const body = document.body?.innerText || '';
            const url = window.location.href;
            const agentRoute = /[?&]tab_name=integrated-agent\b/i.test(url);
            const genericAgentRoute = /[?&]agent_name=(pippit_nest_agent|.+agent)/i.test(url);

            if (/生成视频|正在生成视频|ModelName:\s*seedance|OutputPath: .*\.mp4|生成中，大约还需/i.test(body)) {
                return 'generating';
            }

            if (/图片创作任务|生成图像|Seedream|图片生成/.test(body)) {
                return 'image-task';
            }

            if (/视频生成|技能学习|正在加载技能|片段视频任务|任务规划|todo_write|Todos have been modified successfully/i.test(body)) {
                return 'agent-tool-route';
            }

            if (agentRoute && genericAgentRoute) {
                return 'agent-tool-route';
            }

            if (/工具调用|执行命令|Command:\s|我需要先确认当前目录|ls -la|bash -lc|load_skill/.test(body)) {
                return 'agent-tool-route';
            }

            if (agentRoute && /生成任务已启动|综合助手|与综合助手对话|资源.?媒体/.test(body)) {
                return 'integrated-agent-chat-route';
            }

            if (agentRoute) {
                return 'integrated-agent-chat-route';
            }

            if (/资源.?媒体|与综合助手对话|新对话|资产库/.test(body)) {
                return 'agent-chat-surface';
            }

            if (/生成中|排队中|处理中|创作中|渲染中/.test(body)) {
                return 'generating';
            }

            if (/下载|导出|保存/.test(body)) {
                return 'download-ready';
            }

            if (document.querySelector('video')) {
                return 'video-ready';
            }

            return 'unknown';
        });
    }

    private async sendIntegratedAgentCorrection(): Promise<void> {
        if (!this.page) return;

        const correction = [
            '纠正：上一轮任务路由错了。',
            '这不是图片创作任务。',
            '请改为视频生成任务，并继续使用 Seedance 2.0 Fast。',
            '请直接生成 9:16 竖屏、10 秒视频，不要生成图片，不要返回图片方案。'
        ].join(' ');

        await this.injectPrompt(correction);

        await this.semanticClick('Send Corrective Instruction', [
            { kind: 'css', selector: 'button[class*="sendMessageTool"]' },
            { kind: 'css', selector: 'button[class*="sendButton"]' },
            { kind: 'css', selector: 'button[type="submit"]' },
            { kind: 'text', text: /发送|提交|继续|Send/i }
        ]);
    }

    private async downloadVideoFallback(manifestId: string): Promise<string | null> {
        if (!this.page) return null;

        const completionDeadline = Date.now() + Number(process.env.E2E_SEEDANCE_COMPLETION_TIMEOUT_MS || '360000');

        // Strategy 1: Click visible download button and save browser download
        while (Date.now() < completionDeadline) {
            try {
                const downloadTexts = [/下载|瀵煎嚭|保存|Download|Export/i];
                for (const text of downloadTexts) {
                    const btn = this.page.getByText(text, { exact: false }).first();
                    if (await btn.count()) {
                        const [download] = await Promise.all([
                            this.page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
                            btn.click()
                        ]);
                        if (download) {
                            const tmpPath = path.join(process.cwd(), '.runtime', 'seedance-fallback');
                            if (!fs.existsSync(tmpPath)) fs.mkdirSync(tmpPath, { recursive: true });
                            const outPath = path.join(tmpPath, `seedance_${manifestId}_${Date.now()}.mp4`);
                            await download.saveAs(outPath);
                            return outPath;
                        }
                    }
                }
            } catch {
                // continue to source extraction
            }

            const src = await this.resolveGeneratedVideoSource();
            if (src) {
                console.log(`[XiaoYunQue] Result panel exposed a playable video source: ${src.slice(0, 120)}...`);
                const resp = await this.page.request.get(src);
                if (resp.ok()) {
                    const buffer = await resp.body();
                    return this.saveVideoAsset(buffer, manifestId);
                }

                console.warn(`[XiaoYunQue] Direct request download returned ${resp.status()} for ${src.slice(0, 120)}..., retrying via in-page fetch.`);
                const browserFetched = await this.fetchVideoViaPage(src);
                if (browserFetched) {
                    return this.saveVideoAsset(browserFetched, manifestId);
                }
            }

            const openedPreview = await this.tryOpenGeneratedArtifactPreview();
            if (openedPreview) {
                const previewSrc = await this.resolveGeneratedVideoSource();
                if (previewSrc) {
                    console.log(`[XiaoYunQue] Opened artifact preview and found video source: ${previewSrc.slice(0, 120)}...`);
                    const previewResp = await this.page.request.get(previewSrc);
                    if (previewResp.ok()) {
                        const previewBuffer = await previewResp.body();
                        return this.saveVideoAsset(previewBuffer, manifestId);
                    }

                    const previewFetched = await this.fetchVideoViaPage(previewSrc);
                    if (previewFetched) {
                        return this.saveVideoAsset(previewFetched, manifestId);
                    }
                }
            }

            await this.page.waitForTimeout(8000);
        }

        return null;
    }

    private async resolveGeneratedVideoSource(): Promise<string | null> {
        if (!this.page) return null;

        try {
            return await this.page.evaluate(() => {
                const absolutize = (value: string | null | undefined) => {
                    if (!value) return null;
                    if (/^https?:\/\//i.test(value)) return value;
                    try {
                        return new URL(value, window.location.href).toString();
                    } catch {
                        return null;
                    }
                };

                const videos = document.querySelectorAll('video');
                for (const v of videos) {
                    const player = v as HTMLVideoElement;
                    const directSrc = absolutize(player.currentSrc || player.src);
                    if (directSrc) return directSrc;

                    const source = v.querySelector('source');
                    const sourceSrc = absolutize(source?.getAttribute('src') || source?.src);
                    if (sourceSrc) return sourceSrc;
                }

                const resultVideo = document.querySelector('.ag-ui-x-biz-video-part-video') as HTMLVideoElement | null;
                if (resultVideo) {
                    const resultSrc = absolutize(resultVideo.currentSrc || resultVideo.src || resultVideo.getAttribute('src'));
                    if (resultSrc) return resultSrc;
                }

                const artifactLinks = document.querySelectorAll('a, [class*="markdownLink"]');
                for (const link of artifactLinks) {
                    const text = (link.textContent || '').trim();
                    const href = absolutize((link as HTMLAnchorElement).href || link.getAttribute('href') || text);
                    if (href && /\.mp4(\?|$)/i.test(href)) {
                        return href;
                    }
                }

                return null;
            });
        } catch {
            return null;
        }
    }

    private async fetchVideoViaPage(src: string): Promise<Buffer | null> {
        if (!this.page) return null;

        try {
            const payload = await this.page.evaluate(async (videoSrc) => {
                const response = await fetch(videoSrc, { credentials: 'include' });
                if (!response.ok) {
                    return { ok: false, status: response.status, dataUrl: null as string | null };
                }

                const blob = await response.blob();
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onerror = () => reject(new Error('FileReader failed while reading generated video blob.'));
                    reader.onloadend = () => resolve(String(reader.result || ''));
                    reader.readAsDataURL(blob);
                });

                return { ok: true, status: response.status, dataUrl };
            }, src);

            if (!payload.ok || !payload.dataUrl) {
                return null;
            }

            const base64 = payload.dataUrl.split(',')[1];
            if (!base64) {
                return null;
            }

            return Buffer.from(base64, 'base64');
        } catch {
            return null;
        }
    }

    private async tryOpenGeneratedArtifactPreview(): Promise<boolean> {
        if (!this.page) return false;

        const selectors = [
            '[class*="markdownLink"]',
            '[class*="sandboxLink"]',
            '[class*="ag-ui-x-biz-video-part-video"]',
            '[class*="ag-ui-x-biz-video-part"] video',
            '[class*="ag-ui-x-biz-video-part"]'
        ];

        for (const selector of selectors) {
            try {
                const locator = this.page.locator(selector).first();
                if (await locator.isVisible({ timeout: 1000 })) {
                    await locator.click();
                    await this.page.waitForTimeout(3000);
                    return true;
                }
            } catch {
                // keep probing preview affordances
            }
        }

        return false;
    }

    private async captureSemanticDiagnostics(intent: string) {
        if (!this.page) return;
        const stamp = Date.now();
        try {
            const screenshotPath = path.join(process.cwd(), `xyq_semantic_fail_${intent}_${stamp}.png`);
            await this.page.screenshot({ path: screenshotPath, fullPage: true });
        } catch (error: any) {
            SysLogService.warn(`[XiaoYunQue] Failed to capture semantic screenshot: ${error.message}`);
        }

        try {
            const textPath = path.join(process.cwd(), `xyq_semantic_dom_${intent}_${stamp}.txt`);
            const textDump = await this.page.evaluate(() => document.body?.innerText?.slice(0, 8000) || '');
            fs.writeFileSync(textPath, textDump, 'utf8');
        } catch (error: any) {
            SysLogService.warn(`[XiaoYunQue] Failed to capture semantic DOM text: ${error.message}`);
        }

        try {
            const metaPath = path.join(process.cwd(), `xyq_semantic_meta_${intent}_${stamp}.json`);
            const meta = await this.page.evaluate(() => ({
                title: document.title,
                url: window.location.href,
                bodyExcerpt: document.body?.innerText?.slice(0, 2000) || ''
            }));
            fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
        } catch (error: any) {
            SysLogService.warn(`[XiaoYunQue] Failed to capture semantic metadata: ${error.message}`);
        }
    }

    private async semanticWait(
        intent: string,
        strategies: { kind: 'role' | 'text' | 'css'; role?: string; name?: RegExp; text?: RegExp; selector?: string }[]
    ) {
        if (!this.page) throw new Error('Semantic wait requires active page.');
        for (let attempt = 0; attempt < this.semanticMaxRetries; attempt++) {
            for (const strategy of strategies) {
                try {
                    if (strategy.kind === 'role' && strategy.role && strategy.name) {
                        const locator = this.page.getByRole(strategy.role as any, { name: strategy.name });
                        await locator.first().waitFor({ state: 'visible', timeout: 4000 });
                        return locator.first();
                    }
                    if (strategy.kind === 'text' && strategy.text) {
                        const locator = this.page.getByText(strategy.text, { exact: false });
                        await locator.first().waitFor({ state: 'visible', timeout: 4000 });
                        return locator.first();
                    }
                    if (strategy.kind === 'css' && strategy.selector) {
                        const locator = this.page.locator(strategy.selector);
                        await locator.first().waitFor({ state: 'visible', timeout: 4000 });
                        return locator.first();
                    }
                } catch { /* retry best-effort */ }
            }
            await this.page.waitForTimeout(500 * (attempt + 1));
        }
        await this.captureSemanticDiagnostics(intent.replace(/\s+/g, '_'));
        throw new Error(`[XiaoYunQue] Semantic wait failed: ${intent}`);
    }

    private async semanticClick(
        intent: string,
        strategies: { kind: 'role' | 'text' | 'css'; role?: string; name?: RegExp; text?: RegExp; selector?: string }[]
    ) {
        if (!this.page) throw new Error('Semantic click requires active page.');
        for (let attempt = 0; attempt < this.semanticMaxRetries; attempt++) {
            try {
                const locator = await this.semanticWait(intent, strategies);
                await locator.click();
                return;
            } catch { /* retry best-effort */ }
            await this.page.waitForTimeout(500 * (attempt + 1));
        }
        await this.captureSemanticDiagnostics(intent.replace(/\s+/g, '_'));
        throw new Error(`[XiaoYunQue] Semantic click failed: ${intent}`);
    }
}



