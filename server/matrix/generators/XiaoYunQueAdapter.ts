import { BaseVideoGenerator } from './BaseVideoGenerator';
import { SysLogService } from '../../services/sysLogService';
import path from 'path';

export class XiaoYunQueAdapter extends BaseVideoGenerator {
    constructor(channelId: string) {
        super('XiaoYunQue', channelId);
    }

    public async generate(manifestId: string, prompt: string, options?: any): Promise<string> {
        console.log(`[XiaoYunQue] Starting Video Generation for ${manifestId}`);
        await this.init();

        if (!this.page) throw new Error("Ghost context failed to bind");

        let videoFilePath = '';

        try {
            // 1. Enter portal
            console.log(`[XiaoYunQue] Navigating to home...`);
            await this.page.goto('https://xyq.jianying.com/home', { waitUntil: 'networkidle', timeout: 45000 });

            // 2. FORCE entering dedicated Studio (Crucial to bypass Chat Assistant)
            console.log(`[XiaoYunQue] Entering Dedicated Studio...`);
            const newBtn = 'button:has-text("新建"), .semi-button:has-text("新建"), [data-testid="new-creation-btn"]';
            await this.page.waitForSelector(newBtn, { timeout: 15000 });
            await this.page.click(newBtn);

            // Wait for studio to fully swap UI
            await this.page.waitForTimeout(4000);

            // 3. Switch Mode (Force SEEDANCE 2.0)
            console.log(`[XiaoYunQue] Selecting Immersive Short Video (Seedance 2.0)...`);
            const modeBtn = 'div:has(> span:text("模式")), .mode-selector, div:has-text("模式")';
            await this.page.waitForSelector(modeBtn, { timeout: 10000 });
            await this.page.click(modeBtn, { force: true });

            await this.page.waitForTimeout(1500);

            // Find the specific dropdown option
            const videoOption = 'div:has-text("沉浸式短片"), .semi-dropdown-item:has-text("沉浸式短片")';
            await this.page.waitForSelector(videoOption, { timeout: 10000 });
            await this.page.click(videoOption, { force: true });

            // VERIFICATION: Check if the mode text updated to "沉浸式短片"
            await this.page.waitForTimeout(2000);
            const activeModeLabel = await this.page.innerText(modeBtn);
            console.log(`[XiaoYunQue] Verified Active Mode: ${activeModeLabel}`);

            if (!activeModeLabel.includes('短片')) {
                console.warn(`[XiaoYunQue] Mode verify failed. Retrying...`);
                await this.page.click(modeBtn);
                await this.page.click(videoOption, { force: true });
            }

            // 4. Inject Prompt 
            console.log(`[XiaoYunQue] Injecting prompt into Studio Editor...`);
            const inputSelector = '.tiptap.ProseMirror.editor-HT1dqv, .editor-content, [contenteditable="true"]';
            await this.page.waitForSelector(inputSelector, { state: 'visible' });
            await this.page.click(inputSelector);
            // Clear baseline
            await this.page.keyboard.press('Control+A');
            await this.page.keyboard.press('Backspace');
            await this.page.keyboard.type(prompt, { delay: 40 });

            // 5. Ignition
            console.log(`[XiaoYunQue] Launching Rendering Engine...`);
            const startBtn = '.createButton-z2MuSL, button:has-text("开始创作"), .semi-button-primary:has-text("开始创作")';
            await this.page.waitForSelector(startBtn, { state: 'visible' });
            await this.page.click(startBtn);

            // 6. Network Log Interceptor
            console.log(`[XiaoYunQue] Interceptor active. Monitoring CDN streams...`);
            const videoPattern = /\.mp4(\?.*)?$/i;
            const buffer = await this.interceptVideoFile(this.page, videoPattern, 480000);

            // 7. Asset Write
            videoFilePath = this.saveVideoAsset(buffer, manifestId);
            console.log(`[XiaoYunQue] SUCCESS: ${videoFilePath}`);

        } catch (error: any) {
            console.error(`[XiaoYunQue] FATAL: ${error.message}`);
            try {
                const errPath = `error_final_check_${Date.now()}.png`;
                await this.page.screenshot({ path: errPath });
                console.log(`[XiaoYunQue] Error captured at ${errPath}`);
            } catch { }
            throw error;
        } finally {
            await this.cleanup();
        }

        return videoFilePath;
    }
}
