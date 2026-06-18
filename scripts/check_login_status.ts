import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

async function check() {
    const profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_AskStudio');
    if (!fs.existsSync(profileDir)) {
        console.log('STATUS: PROFILE_MISSING');
        return;
    }
    const context = await chromium.launchPersistentContext(profileDir, {
        headless: true,
    });
    const page = await context.newPage();
    try {
        await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(5000);
        const url = page.url();
        const content = await page.evaluate(() => document.body.innerText);
        console.log('URL:', url);
        if (url.includes('accounts.google.com') || url.includes('signin')) {
            console.log('STATUS: LOGIN_REQUIRED');
        } else if (content.includes('Channel dashboard') || content.includes('Analytics') || content.includes('Content')) {
            console.log('STATUS: LOGGED_IN');
        } else {
            console.log('STATUS: UNKNOWN');
            console.log('CONTENT_PREVIEW:', content.slice(0, 200).replace(/\n/g, ' '));
        }
    } catch (e: any) {
        console.log('STATUS: ERROR');
        console.log('ERROR:', e.message);
    } finally {
        await context.close();
    }
}

check();
