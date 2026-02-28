import { chromium } from 'playwright';
import path from 'path';

async function verifyAuth() {
    console.log("Starting Auth Verification...");
    const profileId = 'KAREN_AI';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${profileId}`);

    console.log("Using Profile:", userDataDir);
    const context = await chromium.launchPersistentContext(userDataDir, {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const page = await context.newPage();
    console.log("Navigating to YouTube Studio...");
    await page.goto('https://studio.youtube.com/', { waitUntil: 'networkidle' });

    console.log("Current URL:", page.url());
    const title = await page.title();
    console.log("Page Title:", title);

    if (page.url().includes('accounts.google.com')) {
        console.log("STATUS: UNAUTHORIZED (Redirected to Login)");
        await page.screenshot({ path: 'auth_failed.png' });
    } else {
        console.log("STATUS: AUTHORIZED");
    }

    await context.close();
}

verifyAuth().catch(console.error);
