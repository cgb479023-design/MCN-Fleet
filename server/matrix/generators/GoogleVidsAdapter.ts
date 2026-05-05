import { BaseVideoGenerator } from './BaseVideoGenerator';
import { SysLogService } from '../../services/sysLogService';

/**
 * GoogleVidsAdapter: Implements the Ghost Engine for Google Vids.
 * V8.5 Sovereignty: Standard Playwright Log Interceptor pattern.
 */
export class GoogleVidsAdapter extends BaseVideoGenerator {
    constructor(channelId: string) {
        super('GoogleVids', channelId);
    }

    public async generate(manifestId: string, prompt: string, options?: any): Promise<string> {
        SysLogService.info(`[GoogleVids] Activating stealth ghost for ${manifestId}`);
        await this.init();

        if (!this.page) throw new Error("Ghost context failed to bind");

        let videoFilePath = '';

        try {
            SysLogService.info(`[GoogleVids] Accessing Google Vids Workspace...`);
            // Google Vids is part of Workspace, usually at docs.google.com/video
            await this.page.goto('https://docs.google.com/video', { waitUntil: 'domcontentloaded', timeout: 30000 });

            // 1. Trigger "New Video"
            SysLogService.info(`[GoogleVids] Injecting biological prompt: ${prompt.substring(0, 30)}...`);

            // Wait for the "Help me create" or "New" button - using semantic selector
            const createBtn = await this.page.waitForSelector('div[role="button"]:has-text("Create"), div[aria-label*="Create"]', { timeout: 15000 });
            await createBtn.click();

            // 2. Fill Prompt
            await this.page.waitForSelector('textarea, div[role="textbox"]', { timeout: 10000 });
            await this.page.fill('textarea, div[role="textbox"]', prompt);

            // 3. Ignite Generation
            await this.page.keyboard.press('Enter');

            SysLogService.info(`[GoogleVids] Rendering in progress. Awaiting network payload (Log Interceptor ACTIVE)...`);

            // 4. Intercept video stream (Log Interceptor Pattern)
            // Google Docs often uses 'videoplayback' or 'blob' URLs for the final render
            const videoRegex = /videoplayback|blob:.+|vids\.googleusercontent\.com/i;
            const buffer = await this.interceptVideoFile(this.page, videoRegex, 600000);

            // 5. Manifest locally
            videoFilePath = this.saveVideoAsset(buffer, manifestId);

        } catch (error: any) {
            SysLogService.error(`[GoogleVids] Generation trajectory collapsed: ${error.message}`);
            throw error;
        } finally {
            await this.cleanup();
        }

        return videoFilePath;
    }
}
