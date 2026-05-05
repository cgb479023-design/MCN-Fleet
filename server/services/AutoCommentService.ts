import { SysLogService } from './sysLogService';
import { chromium, Page } from 'playwright';
import path from 'path';
import { SemanticDomIntrospector, type SemanticDomStrategy } from '../matrix/SemanticDomIntrospector';

export interface InitialCommentResult {
    commentStatus: 'POSTED';
    pinnedCommentStatus: 'POSTED' | 'SKIPPED' | 'FAILED';
}

export class AutoCommentService {
    private static readonly semanticMaxRetries = 3;
    private static semanticMap = new WeakMap<Page, SemanticDomIntrospector>();

    private static getSemantic(page: Page): SemanticDomIntrospector {
        let semantic = this.semanticMap.get(page);
        if (!semantic) {
            semantic = new SemanticDomIntrospector(page, {
                moduleName: 'AutoComment',
                maxRetries: AutoCommentService.semanticMaxRetries
            });
            this.semanticMap.set(page, semantic);
        }
        return semantic;
    }

    private static async semanticWait(page: Page, intent: string, strategies: SemanticDomStrategy[]) {
        await AutoCommentService.getSemantic(page).waitVisible(intent, strategies);
    }

    private static async semanticClick(page: Page, intent: string, strategies: SemanticDomStrategy[]) {
        await AutoCommentService.getSemantic(page).click(intent, strategies);
    }

    private static async semanticFill(page: Page, intent: string, value: string, strategies: SemanticDomStrategy[]) {
        await AutoCommentService.getSemantic(page).fill(intent, value, strategies, false);
    }
    /**
     * Launch autonomous browser to navigate to videoUrl and post pinnedComment
     */
    public static async postInitialComments(videoUrl: string, channelId: string, pinnedComment: string): Promise<InitialCommentResult> {
        SysLogService.info(`[AutoComment] Initiating owner-authenticated comment on ${videoUrl} for channel ${channelId}`);

        const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${channelId}`);

        try {
            const context = await chromium.launchPersistentContext(userDataDir, {
                headless: process.env.HEADLESS !== 'false',
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            });
            const page = await context.newPage();

            // Navigate to video
            SysLogService.info('[AutoComment] Navigating to target video...');
            await page.goto(videoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

            // Wait a bit for video to load and comment section to begin initializing
            await page.waitForTimeout(5000);

            // Scroll to trigger lazy loading of comments
            await page.evaluate(() => window.scrollBy(0, 900));
            await page.waitForTimeout(2000);
            SysLogService.info('[AutoComment] Finding comment placeholder...');

            try {
                if (await this.hasCommentThread(page, pinnedComment)) {
                    SysLogService.info('[AutoComment] Target comment already exists; skipping duplicate post.');
                    if (await this.isCommentPinned(page, pinnedComment)) {
                        return { commentStatus: 'POSTED', pinnedCommentStatus: 'POSTED' };
                    }
                    const pinnedCommentStatus = await this.attemptPinComment(page, pinnedComment);
                    return {
                        commentStatus: 'POSTED',
                        pinnedCommentStatus: pinnedCommentStatus === 'FAILED' ? 'SKIPPED' : pinnedCommentStatus
                    };
                }

                // Wait for the simplebox placeholder and click it
                await AutoCommentService.semanticWait(page, 'Comment Placeholder', [
                    { kind: 'text', text: /add a comment|发表评论|添加评论|留下评论/i },
                    { kind: 'css', selector: '#simplebox-placeholder' }
                ]);
                await AutoCommentService.semanticClick(page, 'Comment Placeholder', [
                    { kind: 'text', text: /add a comment|发表评论|添加评论|留下评论/i },
                    { kind: 'css', selector: '#simplebox-placeholder' }
                ]);

                // Wait for the input div
                SysLogService.info('[AutoComment] Typing comment payload...');
                await AutoCommentService.semanticWait(page, 'Comment Input', [
                    { kind: 'role', role: 'textbox', name: /comment|评论|留言/i },
                    { kind: 'css', selector: '#contenteditable-root' }
                ]);
                await AutoCommentService.semanticFill(page, 'Comment Input', pinnedComment, [
                    { kind: 'role', role: 'textbox', name: /comment|评论|留言/i },
                    { kind: 'css', selector: '#contenteditable-root' }
                ]);

                // Submit
                SysLogService.info('[AutoComment] Formulating submit act...');
                await AutoCommentService.semanticClick(page, 'Submit Comment', [
                    { kind: 'role', role: 'button', name: /comment|发表评论|回复|發布評論|發佈評論/i },
                    { kind: 'css', selector: '#submit-button' }
                ]);

                SysLogService.info('[AutoComment] 🎯 Comment successfully deployed.');
                await page.locator('ytd-commentbox #submit-button button[aria-label="Comment"], ytd-commentbox #submit-button')
                    .first()
                    .click({ timeout: 10000 })
                    .catch(async () => {
                        if (!await this.hasCommentThread(page, pinnedComment)) {
                            throw new Error('Precise YouTube comment submit button was not clickable.');
                        }
                    });
                await this.waitForCommentThread(page, pinnedComment);
                await page.waitForTimeout(3000); // Give it time to register

                // Attempt to Pin if it's the author
                const pinnedCommentStatus = await this.attemptPinComment(page, pinnedComment);
                return { commentStatus: 'POSTED', pinnedCommentStatus };

            } catch (interactionError: any) {
                SysLogService.warn(`[AutoComment] DOM interaction failed: ${interactionError.message}`);
                // Snapshot for forensics
                await page.screenshot({ path: path.join(process.cwd(), `comment_err_${Date.now()}.png`), fullPage: true });
                throw interactionError;
            } finally {
                await context.close();
            }
        } catch (e: any) {
            SysLogService.error(`[AutoComment] Critical infrastructure failure: ${e.message}`);
            throw e;
        }
    }

    private static async hasCommentThread(page: Page, commentText: string): Promise<boolean> {
        return page.evaluate((needle) => {
            return Array.from(document.querySelectorAll('ytd-comment-thread-renderer'))
                .some(el => (el.textContent || '').includes(needle));
        }, commentText);
    }

    private static async isCommentPinned(page: Page, commentText: string): Promise<boolean> {
        return page.evaluate((needle) => {
            const threads = Array.from(document.querySelectorAll('ytd-comment-thread-renderer'));
            const target = threads.find(el => (el.textContent || '').includes(needle));
            return Boolean(target && /pinned by|pinned comment|置顶|置頂|固定/i.test(target.textContent || ''));
        }, commentText).catch(() => false);
    }

    private static async waitForCommentThread(page: Page, commentText: string): Promise<void> {
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
            if (await this.hasCommentThread(page, commentText)) return;
            await page.waitForTimeout(1000);
        }
        throw new Error('Comment submit did not produce a visible YouTube comment thread.');
    }

    private static async attemptPinComment(page: Page, commentText?: string): Promise<InitialCommentResult['pinnedCommentStatus']> {
        SysLogService.info('[AutoComment] Attempting to pin the new comment...');
        try {
            await page.waitForSelector('ytd-comment-thread-renderer', { state: 'visible', timeout: 30000 });
            const menuOpened = await page.evaluate((needle) => {
                const threads = Array.from(document.querySelectorAll('ytd-comment-thread-renderer'));
                const target = needle
                    ? threads.find(el => (el.textContent || '').includes(needle))
                    : threads[0];
                const button = target?.querySelector('#action-menu button[aria-label="Action menu"]') as HTMLElement | null;
                if (!button) return false;
                button.click();
                return true;
            }, commentText || '');
            if (menuOpened) {
                await page.waitForTimeout(1000);
                const pinBtn = page.getByText(/^Pin$/i).last();
                if (await pinBtn.count()) {
                    await pinBtn.click();
                    await page.waitForTimeout(1000);
                    const confirmPin = page.getByRole('button', { name: /^Pin$/i }).last();
                    if (await confirmPin.count()) {
                        await confirmPin.click();
                        await page.waitForTimeout(2000);
                    }
                    SysLogService.info('[AutoComment] Comment pinned successfully.');
                    return 'POSTED';
                }
            }

            await AutoCommentService.semanticWait(page, 'Comment Thread', [
                { kind: 'css', selector: 'ytd-comment-thread-renderer' }
            ]);
            await AutoCommentService.semanticClick(page, 'Comment Action Menu', [
                { kind: 'css', selector: 'ytd-comment-thread-renderer #action-menu yt-icon-button' }
            ]);
            await page.waitForTimeout(1000);

            // Different DOM variations for "Pin"
            const pinBtn = page.getByText(/pin|置顶|置頂/i, { exact: false });
            if (await pinBtn.count()) {
                await pinBtn.first().click();
                await page.waitForTimeout(1000);
                // Confirm pin dialog
                await AutoCommentService.semanticClick(page, 'Confirm Pin', [
                    { kind: 'role', role: 'button', name: /pin|确认|確定/i },
                    { kind: 'css', selector: 'yt-button-renderer#confirm-button' }
                ]);
                SysLogService.info('[AutoComment] 📌 Comment pinned successfully.');
                return 'POSTED';
            } else {
                SysLogService.info('[AutoComment] Pin button not found (perhaps already pinned or not logged in as owner).');
                return 'SKIPPED';
            }
        } catch (e) {
            SysLogService.warn('[AutoComment] Pin flow aborted or timed out.');
            return 'FAILED';
        }
    }
}
