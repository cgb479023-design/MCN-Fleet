import { SysLogService } from './sysLogService';
import { chromium } from 'playwright';
import path from 'path';

export class AutoCommentService {
    /**
     * Launch autonomous browser to navigate to videoUrl and post pinnedComment
     */
    public static async postInitialComments(videoUrl: string, channelId: string, pinnedComment: string): Promise<void> {
        SysLogService.info(`[AutoComment] Initiating ghost engine to comment on ${videoUrl} for channel ${channelId}`);

        const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${channelId}`);

        try {
            const context = await chromium.launchPersistentContext(userDataDir, {
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            });
            const page = await context.newPage();

            // Navigate to video
            SysLogService.info('[AutoComment] Navigating to target video...');
            await page.goto(videoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

            // Wait a bit for video to load and comment section to begin initializing
            await page.waitForTimeout(5000);

            // Scroll to trigger lazy loading of comments
            await page.evaluate(() => window.scrollBy(0, 500));
            SysLogService.info('[AutoComment] Finding comment placeholder...');

            try {
                // Wait for the simplebox placeholder and click it
                await page.waitForSelector('#simplebox-placeholder', { state: 'visible', timeout: 15000 });
                await page.click('#simplebox-placeholder', { timeout: 5000 });

                // Wait for the input div
                SysLogService.info('[AutoComment] Typing comment payload...');
                await page.waitForSelector('#contenteditable-root', { state: 'visible', timeout: 10000 });
                await page.fill('#contenteditable-root', pinnedComment);

                // Submit
                SysLogService.info('[AutoComment] Formulating submit act...');
                await page.waitForSelector('#submit-button', { state: 'visible' });
                await page.click('#submit-button');

                SysLogService.info('[AutoComment] 🎯 Comment successfully deployed.');
                await page.waitForTimeout(3000); // Give it time to register

                // Attempt to Pin if it's the author
                await this.attemptPinComment(page);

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

    private static async attemptPinComment(page: any): Promise<void> {
        SysLogService.info('[AutoComment] Attempting to pin the new comment...');
        try {
            await page.waitForSelector('ytd-comment-thread-renderer', { state: 'visible', timeout: 10000 });
            await page.click('ytd-comment-thread-renderer #action-menu yt-icon-button');
            await page.waitForTimeout(1000);

            // Different DOM variations for "Pin"
            const pinBtn = await page.$('ytd-menu-navigation-item-renderer:has-text("Pin"), tp-yt-paper-listbox yt-formatted-string:has-text("Pin")');
            if (pinBtn) {
                await pinBtn.click();
                await page.waitForTimeout(1000);
                // Confirm pin dialog
                await page.click('yt-button-renderer#confirm-button');
                SysLogService.info('[AutoComment] 📌 Comment pinned successfully.');
            } else {
                SysLogService.info('[AutoComment] Pin button not found (perhaps already pinned or not logged in as owner).');
            }
        } catch (e) {
            SysLogService.warn('[AutoComment] Pin flow aborted or timed out.');
        }
    }
}
