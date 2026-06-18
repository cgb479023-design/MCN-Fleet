import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';

/**
 * ArenaGhostService: Specialized provider for arena.ai (LMSYS Chatbot Arena).
 */
export class ArenaGhostService extends WebGhostEngine {
    constructor() {
        super(
            'Arena',
            process.env.ARENA_PROFILE_DIR || 'arena',
            process.env.ARENA_PROFILE_SOURCE_DIR || 'profile_KAREN_AI'
        );
    }

    protected async interact(prompt: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');

        try {
            if (!this.page.url().includes('arena.ai')) {
                SysLogService.info('[Arena] Navigating to Arena AI...');
                await this.page.goto('https://arena.ai/', { waitUntil: 'domcontentloaded' });
            }

            await this.assertNotBlocked();

            // 1. Switch to Direct Chat Mode
            await this.switchToDirectChat();
            await this.assertNotBlocked();

            // 2. Input Prompt
            const inputSelector = 'textarea[placeholder*="Ask anything" i]';
            await this.page.waitForSelector(inputSelector, { state: 'visible', timeout: 15000 });
            await this.page.fill(inputSelector, prompt);

            // 3. Click Send
            const sent = await this.page.evaluate(() => {
                const buttons = Array.from(document.querySelectorAll('button'));
                const visible = buttons.filter((button) => {
                    const rect = button.getBoundingClientRect();
                    return rect.width > 0 && rect.height > 0;
                });

                const candidate = visible
                    .filter((button) => {
                        const text = (button.textContent || '').trim().toLowerCase();
                        const aria = (button.getAttribute('aria-label') || '').toLowerCase();
                        return !text.includes('add files')
                            && !aria.includes('add files')
                            && !aria.includes('upload')
                            && !aria.includes('attach');
                    })
                    .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0];

                if (!candidate) return false;
                (candidate as HTMLButtonElement).click();
                return true;
            });

            if (!sent) {
                await this.page.focus(inputSelector);
                await this.page.keyboard.press('Enter');
            }

            SysLogService.info('[Arena] Prompt sent. Waiting for response...');
            await this.assertNotBlocked();

            // 4. Handle Terms of Use modal if it appears
            try {
                const agreeBtn = await this.page.waitForSelector('button:has-text("Agree")', { timeout: 3000 });
                if (agreeBtn) await agreeBtn.click();
            } catch {
                // Modal didn't appear, ignore.
            }

            // 5. Wait for and extract response
            const responseSelectors = [
                '.prose',
                '[data-message-author-role="assistant"]',
                '[data-testid="assistant-message"]',
                '.markdown',
                'article'
            ];

            let responseSelector: string | null = null;
            for (const selector of responseSelectors) {
                try {
                    await this.page.waitForSelector(selector, { state: 'visible', timeout: 15000 });
                    responseSelector = selector;
                    break;
                } catch {
                    await this.assertNotBlocked();
                }
            }

            if (!responseSelector) {
                throw new Error('Arena response container did not become visible in time.');
            }

            // Wait for generation to settle a bit before scraping.
            await this.page.waitForTimeout(5000);

            const content = await this.page.evaluate((selector) => {
                const elements = Array.from(document.querySelectorAll(selector));
                return (elements[elements.length - 1]?.textContent || '').trim();
            }, responseSelector);

            if (!content) throw new Error('Arena response is empty');

            SysLogService.info(`[Arena] Response captured (${content.length} chars).`);
            return content.trim();
        } catch (error: any) {
            SysLogService.error('[Arena] Interaction failed', { error: error.message });
            throw error;
        }
    }

    private async assertNotBlocked(): Promise<void> {
        if (!this.page) return;

        const bodyText = await this.page.evaluate(() => document.body?.innerText || '');
        const normalized = String(bodyText || '').replace(/\s+/g, ' ').trim();
        if (!normalized) return;

        if (/reCAPTCHA|无法连接到reCAPTCHA服务|captcha/i.test(normalized)) {
            throw new Error('Arena is blocked by a reCAPTCHA/network gate in the current browser session.');
        }

        if (/Login or Create Account|Continue with Google|Continue with email/i.test(normalized)) {
            throw new Error('Arena requires login after prompt submission before generation can continue.');
        }
    }

    /**
     * Navigates the UI to 'Direct' mode if not already active.
     */
    private async switchToDirectChat() {
        if (!this.page) return;

        try {
            const isDirect = await this.page.evaluate(() => document.body.textContent?.includes('Direct Chat'));
            if (isDirect) return;

            SysLogService.info('[Arena] Switching to Direct Chat mode...');

            const modeDropdown = await this.page.waitForSelector('button:has-text("Battle")');
            await modeDropdown.click();

            const directOption = await this.page.waitForSelector('button:has-text("Direct")');
            await directOption.click();

            await this.page.waitForTimeout(2000);
        } catch (error: any) {
            SysLogService.warn('[Arena] Mode switch failed, continuing with current context...', { error: error.message });
        }
    }
}
