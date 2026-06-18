import { test, expect } from '@playwright/test';
import path from 'path';

test('check askstudio login', async ({ }) => {
    const profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_AskStudio');
    const { chromium } = require('playwright');
    const context = await chromium.launchPersistentContext(profileDir, {
        headless: true,
    });
    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/');
    await page.waitForTimeout(5000);
    const content = await page.innerText('body');
    console.log('URL:', page.url());
    if (page.url().includes('accounts.google.com')) {
        console.log('STATUS: LOGIN_REQUIRED');
    } else if (content.includes('Channel dashboard') || content.includes('Analytics')) {
        console.log('STATUS: LOGGED_IN');
    } else {
        console.log('STATUS: UNKNOWN');
        console.log('CONTENT_PREVIEW:', content.slice(0, 500));
    }
    await context.close();
});
