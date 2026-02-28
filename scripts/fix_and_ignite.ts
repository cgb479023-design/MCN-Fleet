import { chromium, Page } from 'playwright';
import path from 'path';

/**
 * 🔧 修复脚本：将视频从 Private 改为 Public，然后注入评论
 */
const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI');
const VIDEO_ID = 'cimTJb7Qu5U';
const STUDIO_EDIT_URL = `https://studio.youtube.com/video/${VIDEO_ID}/edit`;
const VIDEO_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

const IGNITION_COMMENTS = [
    'Wait! Watch until the end... you WON\'T believe what happens next! 🐴🔥 Drop a 🔥 if this blew your mind!',
    'This is literally the craziest horse moment I\'ve ever seen 😱 Who else can\'t stop replaying this?!',
    'I showed this to my friend and they couldn\'t believe it was real 🤯 #shorts',
];

async function main() {
    console.log('========================================');
    console.log('🔧 视频修复 & 重新点火');
    console.log('========================================');

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless: false,
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--disable-setuid-sandbox',
        ]
    });

    const page = await context.newPage();
    page.setDefaultTimeout(30000);

    try {
        // ============================================================
        // Phase 1: 修复可见性 → 设为 Public
        // ============================================================
        console.log('\n🔓 [Phase 1] 修复视频可见性...');
        console.log(`导航到 Studio 编辑页: ${STUDIO_EDIT_URL}`);
        await page.goto(STUDIO_EDIT_URL, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(3000);

        // Look for the visibility section
        console.log('查找可见性设置...');

        // Click on the Visibility dropdown/section
        try {
            // Try clicking visibility button/dropdown in the edit page
            const visibilityBtn = await page.$('ytcp-video-visibility-select, #visibility-select, [aria-label*="Visibility"], [aria-label*="visibility"]');
            if (visibilityBtn) {
                await visibilityBtn.click();
                await page.waitForTimeout(1000);
            } else {
                // Try the dropdown trigger
                await page.click('#basics ytcp-dropdown-trigger, ytcp-icon-button[aria-label*="Visibility"]', { timeout: 5000 });
                await page.waitForTimeout(1000);
            }
        } catch (e) {
            console.log('尝试直接查找 Public 选项...');
        }

        // Try to find and click Public radio
        try {
            await page.click('tp-yt-paper-radio-button[name="PUBLIC"]', { timeout: 5000 });
            console.log('✅ 已选择 Public！');
        } catch {
            // Alternative: look for text "Public" in radio buttons
            try {
                await page.click('tp-yt-paper-radio-button:has-text("Public")', { timeout: 5000 });
                console.log('✅ 已选择 Public (via text)！');
            } catch {
                console.log('⚠️ 无法通过编辑页面修改可见性，尝试通过视频列表修改...');
            }
        }

        // Save if there's a save button
        try {
            await page.click('#save-button, #done-button, button:has-text("Save")', { timeout: 5000 });
            console.log('✅ 保存成功！');
            await page.waitForTimeout(3000);
        } catch {
            console.log('⚠️ 未找到保存按钮');
        }

        // Alternative: Try via the video list visibility editor
        console.log('\n尝试通过视频列表修改可见性...');
        await page.goto('https://studio.youtube.com/channel/UCaVJw-mQc51X8WWssI1vjbg/videos/short', { waitUntil: 'networkidle' });
        await page.waitForTimeout(3000);

        // Screenshot the current state for debugging
        await page.screenshot({ path: 'visibility_debug.png' });

        // Find the video in the list and click its visibility dropdown
        try {
            // Look for the video row
            const videoRow = await page.$(`a[href*="${VIDEO_ID}"]`);
            if (videoRow) {
                console.log('找到视频行！');
                // Find the visibility cell in the same row
                const row = await videoRow.evaluateHandle(el => el.closest('ytcp-video-row'));
                if (row) {
                    // Click on the visibility dropdown in this row
                    const visCell = await page.$(`ytcp-video-row:has(a[href*="${VIDEO_ID}"]) .visibility-column, ytcp-video-row:has(a[href*="${VIDEO_ID}"]) ytcp-dropdown-trigger`);
                    if (visCell) {
                        await visCell.click();
                        await page.waitForTimeout(1000);
                    }
                }
            }
        } catch (e: any) {
            console.log(`视频列表操作: ${e.message}`);
        }

        // Take a screenshot of current state
        await page.screenshot({ path: 'after_visibility_fix.png' });

        // ============================================================
        // Phase 2: 直接在视频页面检查并发评论
        // ============================================================
        console.log('\n💬 [Phase 2] 检查视频公开状态并注入评论...');
        await page.goto(VIDEO_URL, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(5000);

        // Check if we can see comments section
        const commentsBlocked = await page.$('text="Comments are not supported on private videos"');
        if (commentsBlocked) {
            console.log('❌ 视频仍为 Private 状态。评论不可用。');
            console.log('📋 请手动在 YouTube Studio 将视频设为 Public：');
            console.log(`   1. 打开 ${STUDIO_EDIT_URL}`);
            console.log('   2. 点击 Visibility → Public → Save');

            // Keep browser open on the edit page for manual fix
            await page.goto(STUDIO_EDIT_URL, { waitUntil: 'networkidle' });
            console.log('\n浏览器已导航到编辑页面，请手动修改可见性。');
            console.log('修改完成后，浏览器将在 3 分钟后自动关闭。');
            await page.waitForTimeout(180000);
        } else {
            console.log('✅ 视频已公开！开始评论注入...');

            // Scroll to comments
            await page.evaluate(() => window.scrollBy(0, 500));
            await page.waitForTimeout(3000);

            let successCount = 0;
            for (let i = 0; i < IGNITION_COMMENTS.length; i++) {
                try {
                    console.log(`\n  💬 [评论 ${i + 1}/${IGNITION_COMMENTS.length}]`);

                    // Click comment placeholder
                    await page.click('#simplebox-placeholder', { timeout: 10000 });
                    await page.waitForTimeout(1000);

                    // Type comment
                    await page.waitForSelector('#contenteditable-root', { state: 'visible', timeout: 10000 });
                    await page.click('#contenteditable-root');
                    await page.keyboard.type(IGNITION_COMMENTS[i], { delay: 25 });
                    await page.waitForTimeout(500);

                    // Submit
                    await page.click('#submit-button', { timeout: 5000 });
                    console.log(`  ✅ 注入成功: "${IGNITION_COMMENTS[i].substring(0, 50)}..."`);
                    successCount++;
                    await page.waitForTimeout(3000);
                } catch (e: any) {
                    console.warn(`  ❌ 评论 ${i + 1} 失败: ${e.message}`);
                }
            }

            console.log(`\n👻 [GhostFleet] 评论注入: ${successCount}/${IGNITION_COMMENTS.length} 成功`);

            // Observe metrics
            console.log('\n📡 [SensoryObserver] 读取实时指标...');
            try {
                const viewText = await page.evaluate(() => {
                    const el = document.querySelector('ytd-watch-metadata #info span') ||
                        document.querySelector('.view-count');
                    return el?.textContent || '0';
                });
                const viewCount = parseInt(viewText.replace(/[^0-9]/g, '')) || 0;
                console.log(`  👁️  播放量: ${viewCount}`);
                console.log(`  💬 评论数: ${successCount} (刚注入)`);
                const apv = (viewCount / 1000) + (successCount / 10);
                console.log(`  📊 APV: ${apv.toFixed(2)}`);
            } catch {
                console.log('  ⚠️ 指标读取异常（视频可能仍在处理中）');
            }
        }

        // Final screenshot
        const finalPath = path.join(process.cwd(), `fix_result_${Date.now()}.png`);
        await page.screenshot({ path: finalPath, fullPage: true });
        console.log(`\n📸 最终截图: ${finalPath}`);

    } catch (error: any) {
        console.error(`\n❌ 执行异常: ${error.message}`);
        await page.screenshot({ path: `fix_error_${Date.now()}.png` });
    } finally {
        console.log('\n========================================');
        console.log('🎉 修复 & 点火流程完成');
        console.log('========================================');
        console.log('\n⏳ 浏览器 10 秒后关闭...');
        await page.waitForTimeout(10000);
        await context.close();
    }
}

main().catch(err => {
    console.error('Fatal Error:', err.message);
    process.exit(1);
});
