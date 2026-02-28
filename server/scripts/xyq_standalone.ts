/**
 * XiaoYunQue Seedance 2.0 - Standalone Video Generation Test
 * Zero dependency on adapter layer. Uses Playwright directly.
 * 
 * Usage:
 *   Headless:  npx tsx server/scripts/xyq_standalone.ts
 *   Visible:   $env:HEADLESS="false"; npx tsx server/scripts/xyq_standalone.ts
 */
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE');
const HEADLESS = process.env.HEADLESS !== 'false';
const PROMPT = "一只巨大的赛博机械鲨鱼从深海跃出，霓虹灯光映射在金属外壳上，水花四溅，4K超高清，电影级光影，慢动作镜头";
const SCREENSHOT_DIR = path.join(process.cwd(), 'xyq_debug');

function log(msg: string) {
    const ts = new Date().toISOString();
    const line = `[${ts}] ${msg}`;
    console.log(line);
    fs.appendFileSync(path.join(process.cwd(), 'xyq_standalone.log'), line + '\n');
}

function screenshot(page: any, name: string) {
    return page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) });
}

async function main() {
    // Ensure debug dir exists
    if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    // Clear old log
    fs.writeFileSync(path.join(process.cwd(), 'xyq_standalone.log'), '');

    log(`🚀 Starting XiaoYunQue Standalone Test`);
    log(`   Profile: ${PROFILE_DIR}`);
    log(`   Headless: ${HEADLESS}`);

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless: HEADLESS,
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--window-size=1920,1080'
        ],
        viewport: { width: 1920, height: 1080 },
    });

    const page = await context.newPage();
    page.setDefaultTimeout(30000);

    try {
        // ─── STEP 1: Navigate ───
        log('Step 1: Navigating to xyq.jianying.com/home...');
        await page.goto('https://xyq.jianying.com/home', { waitUntil: 'networkidle', timeout: 45000 });
        await page.waitForTimeout(3000);
        await screenshot(page, '01_home');

        // Check login status
        const isLoggedIn = await page.isVisible('text=积分');
        log(`   Login status: ${isLoggedIn ? '✅ Logged in' : '❌ Not logged in'}`);
        if (!isLoggedIn) {
            log('   ABORT: Not logged in. Please login manually first.');
            await context.close();
            return;
        }

        // ─── STEP 2: Dump all interactive elements ───
        log('Step 2: Scanning interactive elements...');
        const elements = await page.evaluate(() => {
            const result: any[] = [];
            // Get all buttons, clickable divs, etc.
            document.querySelectorAll('button, [role="button"], .semi-button').forEach((el: Element) => {
                const rect = el.getBoundingClientRect();
                result.push({
                    tag: el.tagName,
                    text: (el as HTMLElement).innerText?.trim().substring(0, 50),
                    class: el.className?.toString().substring(0, 80),
                    x: Math.round(rect.x),
                    y: Math.round(rect.y),
                    w: Math.round(rect.width),
                    h: Math.round(rect.height),
                });
            });
            return result;
        });
        log(`   Found ${elements.length} interactive elements`);
        fs.writeFileSync(path.join(SCREENSHOT_DIR, 'elements.json'), JSON.stringify(elements, null, 2));

        // ─── STEP 3: Click 模式 (Mode) dropdown ───
        log('Step 3: Looking for 模式 (Mode) dropdown...');
        const modeBtn = page.locator('text=模式').first();
        const modeVisible = await modeBtn.isVisible();
        log(`   模式 button visible: ${modeVisible}`);

        if (modeVisible) {
            await modeBtn.click();
            await page.waitForTimeout(2000);
            await screenshot(page, '02_mode_dropdown');

            // Dump dropdown options
            const dropdownItems = await page.evaluate(() => {
                const items: string[] = [];
                document.querySelectorAll('[class*="dropdown"] [class*="item"], [class*="popover"] [class*="item"], [class*="menu"] [class*="item"]').forEach((el: Element) => {
                    items.push((el as HTMLElement).innerText?.trim());
                });
                // Also get any floating divs that appeared
                document.querySelectorAll('[class*="Popover"], [class*="popover"], [class*="Dropdown"], [class*="dropdown"]').forEach((el: Element) => {
                    items.push(`[CONTAINER] ${(el as HTMLElement).innerText?.trim().substring(0, 200)}`);
                });
                return items;
            });
            log(`   Dropdown items found: ${dropdownItems.length}`);
            dropdownItems.forEach((item, i) => log(`     [${i}] ${item}`));

            // Try to click 沉浸式短片
            log('Step 4: Selecting 沉浸式短片 (Immersive Short Film)...');
            const videoOption = page.locator('text=沉浸式短片').first();
            const videoOptionVisible = await videoOption.isVisible();
            log(`   沉浸式短片 option visible: ${videoOptionVisible}`);

            if (videoOptionVisible) {
                await videoOption.click();
                await page.waitForTimeout(2000);
                await screenshot(page, '03_video_mode_selected');
                log('   ✅ Video mode selected!');
            } else {
                // Try alternative: look for any item with "短片" or "视频"
                log('   ⚠️ 沉浸式短片 not found. Looking for alternatives...');
                const altOption = page.locator('text=/短片|视频生成|Seedance/').first();
                const altVisible = await altOption.isVisible();
                log(`   Alternative option visible: ${altVisible}`);
                if (altVisible) {
                    const altText = await altOption.innerText();
                    log(`   Found alternative: "${altText}". Clicking...`);
                    await altOption.click();
                    await page.waitForTimeout(2000);
                }
                await screenshot(page, '03_alt_mode');
            }
        } else {
            log('   ⚠️ 模式 button NOT visible on page');
            await screenshot(page, '02_no_mode_btn');
        }

        // ─── STEP 5: Inject prompt ───
        log('Step 5: Injecting prompt...');
        const editor = page.locator('[contenteditable="true"]').first();
        const editorVisible = await editor.isVisible();
        log(`   Editor visible: ${editorVisible}`);

        if (editorVisible) {
            await editor.click();
            await page.keyboard.press('Control+A');
            await page.keyboard.press('Backspace');

            // Use Chinese prompt for better compatibility
            await editor.fill(PROMPT);
            await page.waitForTimeout(1000);
            await screenshot(page, '04_prompt_injected');
            log('   ✅ Prompt injected');
        } else {
            log('   ❌ Editor not found!');
        }

        // ─── STEP 6: Click 开始创作 ───
        log('Step 6: Clicking 开始创作...');
        const createBtn = page.locator('text=开始创作').first();
        const createVisible = await createBtn.isVisible();
        log(`   开始创作 button visible: ${createVisible}`);

        if (createVisible) {
            await createBtn.click();
            await page.waitForTimeout(3000);
            await screenshot(page, '05_creating');
            log('   ✅ Creation triggered!');

            // Check if button changed to "创作中..."
            const isCreating = await page.isVisible('text=创作中');
            log(`   创作中... status: ${isCreating}`);
        } else {
            log('   ❌ 开始创作 button not found');
        }

        // ─── STEP 7: Wait and monitor ───
        log('Step 7: Monitoring for completion (up to 5 minutes)...');
        const startTime = Date.now();
        let completed = false;

        for (let i = 0; i < 30; i++) {
            await page.waitForTimeout(10000); // Check every 10s
            const elapsed = Math.round((Date.now() - startTime) / 1000);

            // Check if "创作中" is still showing
            const stillCreating = await page.isVisible('text=创作中');
            // Check if result appeared (image or video)
            const hasResult = await page.isVisible('img[src*="tos"], video, [class*="result"]');

            log(`   [${elapsed}s] Creating: ${stillCreating}, Result: ${hasResult}`);

            if (!stillCreating && hasResult) {
                await screenshot(page, '06_completed');
                log('   ✅ Generation completed!');
                completed = true;
                break;
            }

            if (elapsed > 300) {
                log('   ⏰ Timeout after 5 minutes');
                await screenshot(page, '06_timeout');
                break;
            }
        }

        if (completed) {
            // Take final screenshot
            await screenshot(page, '07_final');
            log('🎉 Test completed successfully!');
        }

    } catch (error: any) {
        log(`❌ FATAL ERROR: ${error.message}`);
        log(`   Stack: ${error.stack}`);
        try { await screenshot(page, 'error_final'); } catch { }
    } finally {
        log('Closing browser context...');
        await context.close();
        log('Done.');
    }
}

main().catch(err => {
    log(`❌ Uncaught Error: ${err.message}`);
    process.exit(1);
});
