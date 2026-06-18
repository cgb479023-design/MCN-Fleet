/**
 * Manual YouTube Login Helper
 * 
 * Opens a Chromium browser window for you to manually login to YouTube Studio.
 * Once you are logged in and see the YouTube Studio dashboard, the script
 * will automatically export and save the session cookies.
 * 
 * Usage: npx tsx scripts/manual_youtube_login.ts
 */

import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const PROFILE_ID = 'KAREN_AI';
const USER_DATA_DIR = path.join(process.cwd(), '.playwright-fleet', `profile_${PROFILE_ID}`);
const COOKIES_OUTPUT = path.join(process.cwd(), '.playwright-fleet', `cookies_${PROFILE_ID.toLowerCase()}.json`);

async function main() {
    console.log('=== MCN Fleet: Manual YouTube Login ===');
    console.log(`Profile: ${PROFILE_ID}`);
    console.log(`UserDataDir: ${USER_DATA_DIR}`);
    console.log(`Cookies will be saved to: ${COOKIES_OUTPUT}`);
    console.log('');
    console.log('🌐 Opening browser... Please login to YouTube Studio manually.');
    console.log('   Once you see the Studio dashboard, the script will auto-save cookies.');
    console.log('');

    if (!fs.existsSync(USER_DATA_DIR)) {
        fs.mkdirSync(USER_DATA_DIR, { recursive: true });
    }

    // Clean lock files
    const lockFiles = ['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', 'lock', '.parentlock'];
    for (const lockFile of lockFiles) {
        const lockPath = path.join(USER_DATA_DIR, lockFile);
        try { fs.rmSync(lockPath, { recursive: true, force: true }); } catch {}
    }

    const clashConfigPath = path.join(process.cwd(), 'config', 'clash.json');
    let proxy: { server: string } | undefined;
    if (fs.existsSync(clashConfigPath)) {
        try {
            const cfg = JSON.parse(fs.readFileSync(clashConfigPath, 'utf-8'));
            const tunMode = cfg?.tunMode !== undefined ? Boolean(cfg.tunMode) : true;
            if (!tunMode) {
                const port = cfg?.mixedPort || 7890;
                proxy = { server: `http://127.0.0.1:${port}` };
            }
        } catch {}
    }

    const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
        headless: false,
        proxy,
        viewport: { width: 1280, height: 800 },
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
    });

    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 120000 });

    console.log('⏳ Waiting for you to complete login...');
    console.log('   (Script checks every 5 seconds if you reached YouTube Studio)');
    console.log('');

    // Poll until we detect the user is logged in to YouTube Studio
    const maxWaitMs = 10 * 60 * 1000; // 10 minutes
    const startedAt = Date.now();

    while (Date.now() - startedAt < maxWaitMs) {
        await page.waitForTimeout(5000);

        const currentUrl = page.url();
        const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');

        // Check if we're on a Google login page
        const onLoginPage =
            /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl) ||
            /email or phone|password|use your google account|sign in/i.test(bodyText);

        if (onLoginPage) {
            const elapsed = Math.round((Date.now() - startedAt) / 1000);
            console.log(`   [${elapsed}s] Still on login page... (${currentUrl.slice(0, 80)})`);
            continue;
        }

        // Check if we're on YouTube Studio
        const onStudio =
            /studio\.youtube\.com/i.test(currentUrl) &&
            !/signin|accounts\.google\.com/i.test(currentUrl);

        if (onStudio) {
            console.log('');
            console.log('✅ YouTube Studio detected! Saving cookies...');

            const cookies = await context.cookies();
            
            // Filter to YouTube-relevant cookies
            const ytCookies = cookies.filter(c => 
                c.domain.includes('youtube.com') || 
                c.domain.includes('google.com') ||
                c.domain.includes('.google.com')
            );

            fs.writeFileSync(COOKIES_OUTPUT, JSON.stringify(ytCookies, null, 2), 'utf-8');
            console.log(`✅ Saved ${ytCookies.length} cookies to ${COOKIES_OUTPUT}`);
            console.log('');
            console.log('🎉 Login complete! You can now close this browser window.');
            console.log('   Run the server again: npm run dev');

            // Wait 3s so user can see the message, then close
            await page.waitForTimeout(3000);
            await context.close();
            return;
        }

        const elapsed = Math.round((Date.now() - startedAt) / 1000);
        console.log(`   [${elapsed}s] Current URL: ${currentUrl.slice(0, 80)}`);
    }

    console.log('❌ Timed out waiting for YouTube Studio login (10 minutes).');
    await context.close();
    process.exit(1);
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
