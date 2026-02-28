import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';

/**
 * GeminiGhostService: Specialized provider for gemini.google.com.
 */
export class GeminiGhostService extends WebGhostEngine {
    constructor() {
        super('Gemini');
    }

    protected async interact(prompt: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');

        try {
            if (!this.page.url().includes('gemini.google.com')) {
                SysLogService.info('[Gemini] Navigating to Google Gemini...');
                await this.page.goto('https://gemini.google.com/', { waitUntil: 'domcontentloaded' });
            }

            // 1. Find and input prompt
            const inputSelector = 'div[aria-label="Enter a prompt for Gemini"], div.ql-editor.textarea';
            const input = await this.page.waitForSelector(inputSelector, { state: 'visible', timeout: 15000 });

            await input.click();
            await input.fill(prompt);
            await this.page.waitForTimeout(500);

            // 2. Click send button
            const sendButtonSelector = 'button[aria-label="Send message"]';
            const sendButton = await this.page.waitForSelector(sendButtonSelector, { state: 'visible', timeout: 5000 });
            await sendButton.click();

            SysLogService.info('[Gemini] Prompt sent. Waiting for response...');

            // 3. Wait for response to generate
            // Gemini responses can be streaming. We wait for the "stop" button to disappear or a certain timeout.
            // Alternatively, we wait for the last message-content to stabilize.
            await this.page.waitForTimeout(5000); // Initial buffer

            const lastResponseSelector = 'message-content';
            await this.page.waitForSelector(lastResponseSelector, { state: 'visible', timeout: 30000 });

            // Extract the content of the most recent response
            const responses = await this.page.$$(lastResponseSelector);
            const lastResponse = responses[responses.length - 1];

            if (!lastResponse) throw new Error('Could not find response content');

            // Wait for the "generating" state to finish (usually marked by the appearance of feedback buttons)
            await this.page.waitForSelector('.response-executor-tools, .model-response-footer', { timeout: 20000 });

            const content = await lastResponse.textContent();
            if (!content) throw new Error('Response content is empty');

            SysLogService.info(`[Gemini] Response captured (${content.length} chars).`);
            return content.trim();

        } catch (error: any) {
            SysLogService.error('[Gemini] Interaction failed', { error: error.message });
            throw error;
        }
    }
}
