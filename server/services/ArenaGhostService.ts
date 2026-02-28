import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';

/**
 * ArenaGhostService: Specialized provider for arena.ai (LMSYS Chatbot Arena).
 */
export class ArenaGhostService extends WebGhostEngine {
    constructor() {
        super('Arena');
    }

    protected async interact(prompt: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');

        try {
            if (!this.page.url().includes('arena.ai')) {
                SysLogService.info('[Arena] Navigating to Arena AI...');
                await this.page.goto('https://arena.ai/', { waitUntil: 'domcontentloaded' });
            }

            // 1. Switch to Direct Chat Mode
            await this.switchToDirectChat();

            // 2. Input Prompt
            const inputSelector = 'textarea[placeholder="Ask anything…"]';
            await this.page.waitForSelector(inputSelector, { state: 'visible', timeout: 15000 });
            await this.page.fill(inputSelector, prompt);

            // 3. Click Send
            const sendButtonSelector = 'button:has(svg)'; // Targeted arrow icon
            await this.page.click(sendButtonSelector);

            SysLogService.info('[Arena] Prompt sent. Waiting for response...');

            // 4. Handle Terms of Use modal if it appears
            try {
                const agreeBtn = await this.page.waitForSelector('button:has-text("Agree")', { timeout: 3000 });
                if (agreeBtn) await agreeBtn.click();
            } catch { /* Modal didn't appear, ignore */ }

            // 5. Wait for and extract response
            // Response is usually rendered in markdown (.prose class)
            const responseSelector = '.prose';
            await this.page.waitForSelector(responseSelector, { state: 'visible', timeout: 60000 });

            // Wait for generation to stop (streaming indicator or stabilization)
            await this.page.waitForTimeout(5000);

            const content = await this.page.evaluate((selector) => {
                const elements = document.querySelectorAll(selector);
                return elements[elements.length - 1]?.textContent || '';
            }, responseSelector);

            if (!content) throw new Error('Arena response is empty');

            SysLogService.info(`[Arena] Response captured (${content.length} chars).`);
            return content.trim();

        } catch (error: any) {
            SysLogService.error('[Arena] Interaction failed', { error: error.message });
            throw error;
        }
    }

    /**
     * Navigates the UI to 'Direct' mode if not already active.
     */
    private async switchToDirectChat() {
        if (!this.page) return;

        try {
            // Check if already in Direct Chat
            const isDirect = await this.page.evaluate(() => document.body.textContent?.includes('Direct Chat'));
            if (isDirect) return;

            SysLogService.info('[Arena] Switching to Direct Chat mode...');

            // Click Mode Dropdown
            const modeDropdown = await this.page.waitForSelector('button:has-text("Battle")');
            await modeDropdown.click();

            // Select Direct
            const directOption = await this.page.waitForSelector('button:has-text("Direct")');
            await directOption.click();

            await this.page.waitForTimeout(2000);
        } catch (error: any) {
            SysLogService.warn('[Arena] Mode switch failed, continuing with current context...', { error: error.message });
        }
    }
}
