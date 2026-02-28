import { chromium } from 'playwright';
import { StealthProfile } from '../matrix/StealthProfile';
import path from 'path';
import fs from 'fs';

async function diagnoseSelectors() {
    const profileId = 'XiaoYunQue_SEEDANCE';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE');

    console.log('🔍 [Diagnostic] Launching XiaoYunQue with SEEDANCE profile...');

    const context = await chromium.launchPersistentContext(userDataDir, {
        headless: true,
        args: ['--disable-blink-features=AutomationControlled']
    });

    const page = await context.newPage();
    try {
        await page.goto('https://xyq.jianying.com/home', { waitUntil: 'networkidle' });
        await page.screenshot({ path: 'diagnostic_home.png' });

        const buttons = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('button, div[role="button"], a[role="button"]')).map(el => ({
                text: el.textContent?.trim(),
                id: el.id,
                class: el.className,
                rect: el.getBoundingClientRect()
            }));
        });

        const modeExists = await page.evaluate(() => {
            if (document.querySelector('[class*="seedance"], [data-mode*="seedance"]')) return true;
            const candidates = Array.from(document.querySelectorAll('button, div[role="button"], a[role="button"]'));
            return candidates.some(el => (el.textContent || '').toLowerCase().includes('seedance'));
        });

        const dump = {
            buttons,
            modeExists,
            timestamp: new Date().toISOString()
        };
        fs.writeFileSync('selectors_dump.json', JSON.stringify(dump, null, 2));
        console.log('✅ Diagnostic complete. Results written to selectors_dump.json');

    } catch (err: any) {
        console.error('❌ Diagnostic Failed:', err.message);
    } finally {
        await context.close();
    }
}

diagnoseSelectors();
