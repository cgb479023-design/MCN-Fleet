import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';
import { HumanJitter } from './HumanJitter';

export interface GhostSwarmResult {
    postedCount: number;
    errors: string[];
}

export class GhostCommentService {
    private static readonly GHOST_PROFILES = [
        'GHOST_01', 'GHOST_02', 'GHOST_03', 'GHOST_04', 'GHOST_05'
    ];

    private static readonly COMMENT_TEMPLATES = [
        "Wait! Did you see that glitch at 0:12? 😱",
        "AI is getting too real... the karma is instant! 🔥",
        "Stop! This is exactly why we need to be careful with robots. 🤖",
        "Unbelievable! The physics in this one are insane. 🎯",
        "Look at the way it predicts human panic. Truly lethal quality. 💀",
        "I've watched this 5 times and I still don't know how the AI did that. 🤯",
        "Pure dopamine. More AI leaks please! 💉"
    ];

    /**
     * Deploys a swarm of puppet accounts to post comments on a video.
     */
    public static async deployPuppetSwarm(videoUrl: string, channelId: string, count: number = 3, customComments?: string[]): Promise<GhostSwarmResult> {
        SysLogService.info(`[GhostSwarm] Deploying ${count} puppets on ${videoUrl}...`);
        
        const result: GhostSwarmResult = { postedCount: 0, errors: [] };
        const profilesToUse = this.GHOST_PROFILES.slice(0, Math.min(count, this.GHOST_PROFILES.length));

        for (const profileId of profilesToUse) {
            try {
                const comment = (customComments && customComments[result.postedCount]) || undefined;
                const posted = await this.postPuppetComment(videoUrl, profileId, comment);
                if (posted) {
                    result.postedCount++;
                }
            } catch (err: any) {
                const msg = `Profile ${profileId} failed: ${err.message}`;
                SysLogService.warn(`[GhostSwarm] ${msg}`);
                result.errors.push(msg);
            }
        }

        SysLogService.info(`[GhostSwarm] Swarm mission complete. Success: ${result.postedCount}/${profilesToUse.length}`);
        return result;
    }

    private static async postPuppetComment(videoUrl: string, profileId: string, customComment?: string): Promise<boolean> {
        const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${profileId}`);
        
        // Basic cleanup of lock files
        const lockFile = path.join(userDataDir, 'SingletonLock');
        if (fs.existsSync(lockFile)) {
            try { fs.unlinkSync(lockFile); } catch {}
        }

        const fingerprint = StealthProfile.generate(profileId);
        const context = await chromium.launchPersistentContext(userDataDir, {
            headless: process.env.HEADLESS !== 'false',
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled', '--mute-audio']
        });

        await context.addInitScript(StealthProfile.getInjectionScript(fingerprint));

        try {
            const page = await context.newPage();
            await page.goto(videoUrl, { waitUntil: 'networkidle', timeout: 45000 });

            // Verify if logged in (simple check)
            const isLoggedIn = await page.evaluate(() => !!document.querySelector('#avatar-btn'));
            if (!isLoggedIn) {
                throw new Error("Not logged in");
            }

            // Scroll to comment area with jitter
            await HumanJitter.jitterScroll(page, 600 + Math.random() * 400);
            await HumanJitter.randomDelay(1000, 3000);
            
            // Use custom comment or fallback to templates
            const commentText = customComment || this.COMMENT_TEMPLATES[Math.floor(Math.random() * this.COMMENT_TEMPLATES.length)];
            
            // Interaction with jitter
            const placeholder = await page.waitForSelector('#placeholder-area', { timeout: 15000 });
            await HumanJitter.jitterMouse(page, '#placeholder-area');
            await placeholder.click();
            await HumanJitter.randomDelay(500, 1200);
            await HumanJitter.jitterType(page, commentText);
            
            await HumanJitter.randomDelay(800, 2000);
            await HumanJitter.jitterMouse(page, '#submit-button');
            await page.click('#submit-button');
            
            await HumanJitter.randomDelay(2000, 4000);

            // Like the video as puppet
            SysLogService.info(`[GhostSwarm] ${profileId} liking the video...`);
            const likeBtn = await page.waitForSelector('segmented-like-dislike-button-view-model button, ytd-toggle-button-renderer button[aria-label*="like" i]', { timeout: 10000 }).catch(() => null);
            if (likeBtn) {
                const isLiked = await likeBtn.getAttribute('aria-pressed') === 'true';
                if (!isLiked) {
                    await likeBtn.click();
                    SysLogService.info(`[GhostSwarm] ${profileId} liked the video.`);
                }
            }
            
            await HumanJitter.randomDelay(2000, 5000);
            SysLogService.info(`[GhostSwarm] ${profileId} posted: "${commentText}"`);
            
            return true;
        } finally {
            await context.close();
        }
    }
}
