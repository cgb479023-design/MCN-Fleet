import type { Locator } from 'playwright';
import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';
import { SemanticDomIntrospector, type SemanticDomStrategy } from '../matrix/SemanticDomIntrospector';

/**
 * GeminiGhostService: Specialized provider for gemini.google.com.
 */
export class GeminiGhostService extends WebGhostEngine {
    constructor() {
        super(
            'Gemini',
            process.env.GEMINI_PROFILE_DIR || 'gemini-auth',
            process.env.GEMINI_PROFILE_SOURCE_DIR || 'profile_GEMINIGEN'
        );
    }

    protected async interact(prompt: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');

        const semantic = new SemanticDomIntrospector(this.page, {
            moduleName: 'Gemini',
            maxRetries: 3
        });

        try {
            if (!this.page.url().includes('gemini.google.com')) {
                SysLogService.info('[Gemini] Navigating to Google Gemini...');
                await this.page.goto('https://gemini.google.com/', { waitUntil: 'domcontentloaded' });
            }

            await this.assertNotBlocked();
            await this.ensureConversationReady();
            await this.assertNotBlocked();

            const inputSelector = await this.resolveInputSelector();
            if (!inputSelector) {
                throw new Error('Gemini prompt input selector could not be resolved.');
            }

            await this.page.waitForSelector(inputSelector, { state: 'visible', timeout: 20000 });
            try {
                await this.page.click(inputSelector, { timeout: 5000 });
            } catch {
                await this.page.evaluate((selector) => {
                    const element = document.querySelector(selector) as HTMLElement | null;
                    if (element) {
                        element.focus();
                    }
                }, inputSelector);
            }
            await this.page.evaluate(({ selector, value }) => {
                const element = document.querySelector(selector) as HTMLElement | null;
                if (!element) {
                    throw new Error(`Gemini input not found for selector: ${selector}`);
                }

                element.focus();

                if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
                    element.value = value;
                    element.dispatchEvent(new Event('input', { bubbles: true }));
                    element.dispatchEvent(new Event('change', { bubbles: true }));
                    return;
                }

                element.textContent = value;
                element.dispatchEvent(new InputEvent('input', {
                    bubbles: true,
                    inputType: 'insertText',
                    data: value
                }));
            }, { selector: inputSelector, value: prompt });
            await this.page.waitForTimeout(500);

            const sendStrategies: SemanticDomStrategy[] = [
                { kind: 'role', role: 'button', name: /send|发送/i },
                { kind: 'css', selector: 'button[aria-label="Send message"]' },
                { kind: 'css', selector: 'button[aria-label*="发送"]' },
                { kind: 'css', selector: 'message-input button' },
                { kind: 'css', selector: 'button.send-button' },
                { kind: 'css', selector: 'button:has(svg)' }
            ];

            try {
                await semantic.click('Gemini Send Button', sendStrategies);
            } catch (error: any) {
                const clicked = await this.page.evaluate(() => {
                    const buttons = Array.from(document.querySelectorAll('button'));
                    const visible = buttons.filter((button) => {
                        const rect = button.getBoundingClientRect();
                        return rect.width > 0 && rect.height > 0;
                    });
                    const candidate = visible.reverse().find((button) => {
                        const aria = (button.getAttribute('aria-label') || '').toLowerCase();
                        const text = (button.textContent || '').trim().toLowerCase();
                        if (aria.includes('login') || text === '登录') return false;
                        if (aria.includes('send') || aria.includes('发送')) return true;
                        return button.querySelector('svg') !== null;
                    });

                    if (candidate) {
                        (candidate as HTMLButtonElement).click();
                        return true;
                    }

                    return false;
                });

                if (!clicked) {
                    throw error;
                }
            }

            SysLogService.info('[Gemini] Prompt sent. Waiting for response...');

            const lastResponse = await this.waitForLatestResponseLocator();
            const content = await this.waitForResponseToStabilize(lastResponse, prompt);

            if (!content) {
                throw new Error('Response content is empty');
            }

            SysLogService.info(`[Gemini] Response captured (${content.length} chars).`);
            return content.trim();
        } catch (error: any) {
            SysLogService.error('[Gemini] Interaction failed', { error: error.message });
            throw error;
        }
    }

    private async ensureConversationReady(): Promise<void> {
        if (!this.page) return;

        if (await this.resolveInputSelector()) {
            return;
        }

        const starterSelectors = [
            'button[aria-label*="撰写"]',
            'button[aria-label*="计划"]',
            'button[aria-label*="研究"]',
            'button[aria-label*="学习"]',
            'button[aria-label*="write" i]',
            'button[aria-label*="plan" i]',
            'button[aria-label*="research" i]',
            'button[aria-label*="learn" i]',
            'button:has-text("撰写")',
            'button:has-text("计划")',
            'button:has-text("研究")',
            'button:has-text("学习")',
            'a:has-text("与 Gemini 对话")',
            'a:has-text("Chat with Gemini")'
        ];

        for (const selector of starterSelectors) {
            try {
                await this.assertNotBlocked();
                const candidate = this.page.locator(selector).first();
                if (!(await candidate.isVisible({ timeout: 1500 }))) {
                    continue;
                }

                await candidate.click();
                await this.page.waitForTimeout(2500);

                if (await this.resolveInputSelector()) {
                    SysLogService.info(`[Gemini] Bootstrap entry clicked via ${selector}.`);
                    return;
                }
            } catch {
                // continue probing
            }
        }

        await this.page.waitForTimeout(5000);
    }

    private async assertNotBlocked(): Promise<void> {
        if (!this.page) return;

        const bodyText = this.normalizeText(await this.page.evaluate(() => document.body?.innerText || ''));
        if (!bodyText) return;

        if (/异常流量|unusual traffic|suspicious traffic|why did this happen/i.test(bodyText)) {
            throw new Error('Gemini blocked this session with an unusual-traffic anti-abuse page.');
        }

        if (/sign in|登录|choose an account/i.test(bodyText) && /gemini/i.test(bodyText)) {
            throw new Error('Gemini requires an authenticated session before prompt automation can proceed.');
        }
    }

    private async resolveInputSelector(): Promise<string | null> {
        if (!this.page) return null;

        const selectors = [
            'div[aria-label="Enter a prompt for Gemini"]',
            'div[aria-label*="Gemini"]',
            'div[aria-label*="prompt" i]',
            'div[role="textbox"]',
            'rich-textarea [contenteditable="true"]',
            'div.ql-editor.textarea',
            'rich-textarea div[contenteditable="true"]',
            'div[contenteditable="true"]',
            'textarea'
        ];

        for (const selector of selectors) {
            try {
                if (await this.page.locator(selector).first().isVisible({ timeout: 3000 })) {
                    return selector;
                }
            } catch {
                // continue probing
            }
        }

        return null;
    }

    private async waitForLatestResponseLocator(): Promise<Locator> {
        if (!this.page) throw new Error('Page not initialized');

        const responseSelectors = [
            'message-content',
            'model-response message-content',
            'model-response',
            'chat-turn model-response',
            '.model-response-text',
            '.response-content',
            '.markdown',
            'markdown'
        ];

        const deadline = Date.now() + 60000;

        while (Date.now() < deadline) {
            for (const selector of responseSelectors) {
                try {
                    const locator = this.page.locator(selector).last();
                    if (await locator.isVisible({ timeout: 1000 })) {
                        return locator;
                    }
                } catch {
                    // continue probing
                }
            }

            await this.page.waitForTimeout((await this.isGenerationInFlight()) ? 2500 : 1500);
        }

        throw new Error('Gemini response container did not become visible in time.');
    }

    private async waitForResponseToStabilize(locator: Locator, prompt: string): Promise<string> {
        if (!this.page) return '';

        const normalizedPrompt = this.normalizeText(prompt);
        let lastText = '';
        let stableReads = 0;
        const deadline = Date.now() + 45000;

        while (Date.now() < deadline) {
            const text = this.normalizeText(await locator.textContent());
            const stopVisible = await this.isGenerationInFlight();

            if (text && text !== normalizedPrompt) {
                if (text === lastText) {
                    stableReads += 1;
                } else {
                    lastText = text;
                    stableReads = 0;
                }

                if (!stopVisible && stableReads >= 1) {
                    return text;
                }

                if (stableReads >= 2) {
                    return text;
                }
            }

            await this.page.waitForTimeout(2000);
        }

        return lastText;
    }

    private async isGenerationInFlight(): Promise<boolean> {
        if (!this.page) return false;

        const inFlightSelectors = [
            'button[aria-label*="Stop" i]',
            'button[aria-label*="停止" i]',
            'button[aria-label*="Cancel" i]',
            'button[aria-label*="取消" i]',
            'svg.animate-spin'
        ];

        for (const selector of inFlightSelectors) {
            try {
                if (await this.page.locator(selector).first().isVisible({ timeout: 500 })) {
                    return true;
                }
            } catch {
                // continue probing
            }
        }

        return false;
    }

    private normalizeText(value: string | null | undefined): string {
        return String(value || '')
            .replace(/\s+/g, ' ')
            .trim();
    }
}
