import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';

export interface InitialCommentResult {
    posted: boolean;
    error?: string;
    commentUrl?: string;
}

/**
 * AutoCommentService: Handles owner-authenticated comments and pinning.
 */
export class AutoCommentService {
    /**
     * Posts an owner comment and pins it.
     */
    public static async postInitialComments(videoUrl: string, channelId: string, pinnedComment: string): Promise<InitialCommentResult> {
        SysLogService.info(`[AutoComment] Initiating owner-authenticated comment on ${videoUrl} for channel ${channelId}`);

        const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${channelId}`);

        const deepCleanupLockedFiles = (dir: string) => {
            if (!fs.existsSync(dir)) return;
            const skipNames = new Set([
                'LOCK',
                'SingletonCookie',
                'SingletonLock',
                'SingletonSocket',
                'parent.lock',
                'lock',
                '.parentlock'
            ]);
            try {
                const items = fs.readdirSync(dir);
                for (const item of items) {
                    const fullPath = path.join(dir, item);
                    if (skipNames.has(item)) {
                        try {
                            if (fs.statSync(fullPath).isDirectory()) {
                                fs.rmSync(fullPath, { recursive: true, force: true });
                            } else {
                                fs.unlinkSync(fullPath);
                            }
                        } catch {
                            // Locked
                        }
                    } else if (fs.statSync(fullPath).isDirectory()) {
                        deepCleanupLockedFiles(fullPath);
                    }
                }
            } catch {
                // Ignore
            }
        };

        try {
            // Aggressive cleanup before init
            deepCleanupLockedFiles(userDataDir);
            
            const context = await chromium.launchPersistentContext(userDataDir, {
                headless: process.env.HEADLESS !== 'false',
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-blink-features=AutomationControlled'
                ]
            });

            // Cookie Injection
            const cookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
            if (fs.existsSync(cookiesPath)) {
                SysLogService.info(`[AutoComment] Injecting global session cookies...`);
                try {
                    const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
                    await context.addCookies(cookies);
                } catch (err: any) {
                    SysLogService.warn(`[AutoComment] Global cookie injection failed: ${err.message}`);
                }
            }
            const page = await context.newPage();

            // Navigate to video
            SysLogService.info('[AutoComment] Navigating to target video...');
            await page.goto(videoUrl, { waitUntil: 'networkidle', timeout: 60000 });

            // Check if logged in
            const loggedIn = await page.evaluate(() => {
                return document.querySelector('#avatar-btn') !== null;
            });

            if (!loggedIn) {
                SysLogService.warn(`[AutoComment] Not logged in as owner for channel ${channelId}`);
                await context.close();
                return { posted: false, error: 'Authentication required' };
            }

            // Post comment
            SysLogService.info('[AutoComment] Posting comment...');
            await page.click('#placeholder-area');
            await page.keyboard.type(pinnedComment);
            await page.click('#submit-button');
            await page.waitForTimeout(2000);

            // Like the video
            SysLogService.info('[AutoComment] Liking the video...');
            const likeBtn = await page.waitForSelector('segmented-like-dislike-button-view-model button, ytd-toggle-button-renderer button[aria-label*="like" i]', { timeout: 15000 }).catch(() => null);
            if (likeBtn) {
                const isLiked = await likeBtn.getAttribute('aria-pressed') === 'true';
                if (!isLiked) {
                    await likeBtn.click();
                    SysLogService.info('[AutoComment] Video liked.');
                } else {
                    SysLogService.info('[AutoComment] Video already liked.');
                }
            } else {
                SysLogService.warn('[AutoComment] Like button not found.');
            }

            // Find the comment and pin it
            SysLogService.info('[AutoComment] Pinning comment...');
            const menuBtn = await page.waitForSelector('ytd-menu-renderer', { timeout: 10000 });
            await menuBtn.click();
            
            const pinBtn = await page.waitForSelector('tp-yt-paper-item:has-text("Pin")', { timeout: 5000 });
            await pinBtn.click();
            
            const confirmBtn = await page.waitForSelector('#confirm-button', { timeout: 5000 });
            await confirmBtn.click();

            SysLogService.info('[AutoComment] Comment posted and pinned successfully.');
            await context.close();
            return { posted: true };

        } catch (error: any) {
            SysLogService.error(`[AutoComment] Failed to post comment: ${error.message}`);
            return { posted: false, error: error.message };
        }
    }
}
