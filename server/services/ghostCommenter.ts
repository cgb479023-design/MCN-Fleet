import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { config } from '../config';

interface GhostAccount {
    profileId: string;
    email: string;
    password?: string;
    totpSecret?: string;
}

export class GhostCommenter {
    private readonly accountsPath = path.join(process.cwd(), 'config', 'ghost_accounts.json');
    private accounts: GhostAccount[] = [];

    constructor() {
        this.loadAccounts();
    }

    private loadAccounts() {
        try {
            if (fs.existsSync(this.accountsPath)) {
                this.accounts = JSON.parse(fs.readFileSync(this.accountsPath, 'utf-8'));
                SysLogService.info(`[GhostCommenter] Loaded ${this.accounts.length} ghost accounts.`);
            } else {
                SysLogService.warn(`[GhostCommenter] No ghost_accounts.json found at ${this.accountsPath}`);
            }
        } catch (e: any) {
            SysLogService.error(`[GhostCommenter] Error loading ghost accounts: ${e.message}`);
        }
    }

    /**
     * Dispatches the ghost fleet to sequentially like and comment on a target video.
     */
    public async dispatchSwarm(videoUrl: string, comments: string[]): Promise<void> {
        if (this.accounts.length === 0) {
            SysLogService.warn('[GhostCommenter] Ghost fleet empty. Aborting swarm mission.');
            return;
        }

        SysLogService.info(`[GhostCommenter] 👻 Dispatching swarm to ${videoUrl}`);

        // The 3 Mind-Control Archetypes extracted from behavioral data
        // 1. Detail Hunt (视觉寻宝)
        // 2. Conflict/AI Debate (反向心理/引战)
        // 3. Persona Challenge (代入感挑战)
        const ARCHETYPES = [
            'Did anyone else catch that glitch at 0:04? Or am I tripping? 👀',
            'People still in the comments swearing this isnt AI 😂 wait till they see the reflection',
            'If I was that robot I would have done the exact same thing tbh 💀',
            'Who else noticed what she dropped from her bag? 🔍',
            'The "this is 100% real" squad is fighting for their lives in these comments right now lmao',
            'Bro if that happened to my car I would just walk home and start a new life.'
        ];

        for (let i = 0; i < this.accounts.length; i++) {
            const account = this.accounts[i];

            // If the provided comment is missing or generic, inject a high-conversion psychological archetype
            let commentText = comments[i % comments.length] || '';
            if (!commentText || commentText.length < 5 || commentText.toLowerCase().includes('awesome')) {
                commentText = ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)];
            }

            try {
                await this.executeGhostAction(account, videoUrl, commentText);
                // Stagger the comments to avoid triggering spam filters (random delay between 15s to 45s)
                const delay = Math.floor(Math.random() * 30000) + 15000;
                SysLogService.info(`[GhostCommenter] Cooling down for ${delay / 1000}s before next ghost...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } catch (error: any) {
                SysLogService.error(`[GhostCommenter] ❌ Ghost ${account.profileId} failed mission: ${error.message}`);
            }
        }

        SysLogService.info('[GhostCommenter] 🏁 Swarm mission completed.');
    }

    private async executeGhostAction(account: GhostAccount, videoUrl: string, comment: string): Promise<void> {
        const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${account.profileId}`);

        // Ensure directory exists
        if (!fs.existsSync(userDataDir)) {
            fs.mkdirSync(userDataDir, { recursive: true });
        }

        SysLogService.info(`[GhostCommenter] Awakening Ghost: ${account.profileId}`);

        // Launch persistent context
        const context = await chromium.launchPersistentContext(userDataDir, {
            headless: true, // Use headless for rapid background execution
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--mute-audio'],
            locale: 'en-US'
        });

        try {
            const page = await context.newPage();
            page.setDefaultTimeout(30000);

            // 1. Navigate to Video
            SysLogService.info(`[GhostCommenter][${account.profileId}] Infiltrating target URL...`);
            await page.goto(videoUrl, { waitUntil: 'domcontentloaded' });

            // Wait a bit as a human would
            await page.waitForTimeout(5000 + Math.random() * 5000);

            // 2. Click Like button
            try {
                SysLogService.info(`[GhostCommenter][${account.profileId}] Attempting to drop Like...`);
                // Find the like button in modern YouTube UI (often changing, so using evaluate for robust shadow DOM piercing if needed)
                const liked = await page.evaluate(() => {
                    const likeBtn = document.querySelector('like-button-view-model button') ||
                        document.querySelector('ytd-toggle-button-renderer a.ytd-toggle-button-renderer');
                    if (likeBtn && !likeBtn.getAttribute('aria-pressed')?.includes('true')) {
                        (likeBtn as HTMLElement).click();
                        return true;
                    }
                    return false;
                });

                if (liked) {
                    SysLogService.info(`[GhostCommenter][${account.profileId}] 👍 Like confirmed.`);
                } else {
                    SysLogService.info(`[GhostCommenter][${account.profileId}] Already liked or button not found.`);
                }
            } catch (e: any) {
                SysLogService.warn(`[GhostCommenter][${account.profileId}] Like action failed: ${e.message}`);
            }

            await page.waitForTimeout(2000 + Math.random() * 2000);

            // 3. Scroll to comments
            await page.evaluate(() => window.scrollBy(0, 600));
            await page.waitForTimeout(3000); // Wait for comment section to load

            // 4. Leave Comment
            SysLogService.info(`[GhostCommenter][${account.profileId}] Preparing payload: "${comment.substring(0, 20)}..."`);

            // Click placeholder to open input
            await page.waitForSelector('#simplebox-placeholder', { state: 'visible' });
            await page.click('#simplebox-placeholder');

            await page.waitForTimeout(1000);

            // Type comment
            await page.waitForSelector('#contenteditable-root', { state: 'visible' });
            await page.fill('#contenteditable-root', ''); // clear
            await page.type('#contenteditable-root', comment, { delay: 50 }); // type like a human

            await page.waitForTimeout(1000);

            // Click submit
            await page.click('#submit-button');

            // Wait for comment to post
            await page.waitForTimeout(3000);
            SysLogService.info(`[GhostCommenter][${account.profileId}] 💬 Payload delivered successfully.`);

        } finally {
            // Close context to save memory
            await context.close();
            SysLogService.info(`[GhostCommenter] Ghost ${account.profileId} returning to shadows.`);
        }
    }
}
