import { chromium, Page } from 'playwright';
import path from 'path';

/**
 * 🔥 KAREN_AI 点火 + 感知 脚本
 * Phase 1: GhostFleet Ignition — 在视频下方注入置顶评论
 * Phase 2: SensoryObserver — 持续监控 APV 表现
 */
const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI');
const VIDEO_URL = 'https://www.youtube.com/watch?v=cimTJb7Qu5U';

// 评论矩阵：第一条将被置顶，其余作为互动种子
const IGNITION_COMMENTS = [
    'Wait! Watch until the end... you WON\'T believe what happens next! 🐴🔥 Drop a 🔥 if this blew your mind!',
    'This is literally the craziest horse moment I\'ve ever seen 😱 Who else can\'t stop replaying this?!',
    'I showed this to my friend and they couldn\'t believe it was real 🤯 #shorts',
];

async function smartClick(page: Page, selector: string, intent: string, timeout = 10000) {
    try {
        await page.click(selector, { timeout });
    } catch {
        console.warn(`  ⚠️ [${intent}] 标准点击失败，尝试 force click...`);
        try {
            await page.click(selector, { force: true, timeout: 5000 });
        } catch {
            console.warn(`  ❌ [${intent}] force click 也失败了`);
            throw new Error(`无法点击: ${intent}`);
        }
    }
}

async function postComment(page: Page, comment: string, index: number): Promise<boolean> {
    try {
        console.log(`\n  💬 [评论 ${index + 1}] 准备注入...`);

        // Scroll to comment section
        await page.evaluate(() => window.scrollBy(0, 500));
        await page.waitForTimeout(2000);

        // Click comment placeholder to activate input
        await smartClick(page, '#simplebox-placeholder', '评论框占位符');
        await page.waitForTimeout(1000);

        // Wait for editable area and type
        await page.waitForSelector('#contenteditable-root', { state: 'visible', timeout: 10000 });
        await page.click('#contenteditable-root');
        await page.keyboard.type(comment, { delay: 25 });
        await page.waitForTimeout(500);

        // Submit comment
        await smartClick(page, '#submit-button', '提交评论按钮');
        console.log(`  ✅ [评论 ${index + 1}] 注入成功: "${comment.substring(0, 50)}..."`);

        await page.waitForTimeout(3000); // Wait for comment to appear
        return true;
    } catch (e: any) {
        console.warn(`  ❌ [评论 ${index + 1}] 注入失败: ${e.message}`);
        return false;
    }
}

async function pinFirstComment(page: Page): Promise<boolean> {
    try {
        console.log('\n  📌 尝试置顶第一条评论...');

        // Find action menu on the first (most recent) comment
        await page.waitForSelector('ytd-comment-thread-renderer', { state: 'visible', timeout: 10000 });

        // Hover over the first comment to reveal the action menu
        const firstComment = await page.$('ytd-comment-thread-renderer');
        if (firstComment) {
            await firstComment.hover();
            await page.waitForTimeout(500);
        }

        // Click action menu (3 dots)
        await smartClick(page, 'ytd-comment-thread-renderer:first-child #action-menu yt-icon-button, ytd-comment-thread-renderer:first-child yt-icon-button#button', '评论操作菜单');
        await page.waitForTimeout(1000);

        // Click "Pin"
        await smartClick(page, 'tp-yt-paper-item:has-text("Pin"), ytd-menu-service-item-renderer:has-text("Pin")', '置顶选项');
        await page.waitForTimeout(1000);

        // Confirm pin
        try {
            await smartClick(page, 'yt-button-renderer#confirm-button, #confirm-button', '确认置顶', 5000);
            console.log('  ✅ 评论已成功置顶！');
        } catch {
            console.log('  ⚠️ 置顶确认对话框未出现（可能已自动置顶）');
        }

        return true;
    } catch (e: any) {
        console.warn(`  ⚠️ 置顶操作失败: ${e.message}`);
        return false;
    }
}

async function observeMetrics(page: Page): Promise<{ views: number; comments: number; apv: number }> {
    try {
        // Navigate fresh to get latest stats
        await page.goto(VIDEO_URL, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(3000);

        // Get view count
        let viewCount = 0;
        try {
            const viewText = await page.innerText('ytd-watch-metadata #info span, ytd-video-primary-info-renderer .view-count, #count .ytd-video-primary-info-renderer', { timeout: 5000 });
            viewCount = parseInt(viewText.replace(/[^0-9]/g, '')) || 0;
        } catch {
            // Try alternative approach
            const viewText = await page.evaluate(() => {
                const el = document.querySelector('ytd-watch-metadata #info span') ||
                    document.querySelector('.view-count') ||
                    document.querySelector('#info-strings yt-formatted-string');
                return el?.textContent || '0';
            });
            viewCount = parseInt(viewText.replace(/[^0-9]/g, '')) || 0;
        }

        // Scroll to load comments
        await page.evaluate(() => window.scrollBy(0, 600));
        await page.waitForTimeout(2000);

        // Get comment count
        let commentCount = 0;
        try {
            const commentText = await page.innerText('ytd-comments-header-renderer #count span:first-child, #comments #count', { timeout: 5000 });
            commentCount = parseInt(commentText.replace(/[^0-9]/g, '')) || 0;
        } catch {
            commentCount = 0;
        }

        // Calculate APV
        const apv = (viewCount / 1000) + (commentCount / 10);

        return { views: viewCount, comments: commentCount, apv };
    } catch (e: any) {
        console.warn(`  ⚠️ 指标获取异常: ${e.message}`);
        return { views: 0, comments: 0, apv: 0 };
    }
}

async function main() {
    console.log('========================================');
    console.log('🔥 KAREN_AI 点火 & 感知系统 启动');
    console.log(`📺 目标: ${VIDEO_URL}`);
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
        // Phase 1: GhostFleet Ignition — 评论注入
        // ============================================================
        console.log('\n👻 [Phase 1] GhostFleet Ignition — 评论注入');
        console.log('导航到视频页面...');
        await page.goto(VIDEO_URL, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(3000);

        let successCount = 0;
        for (let i = 0; i < IGNITION_COMMENTS.length; i++) {
            const success = await postComment(page, IGNITION_COMMENTS[i], i);
            if (success) successCount++;
            await page.waitForTimeout(2000);

            // Pin the first comment
            if (i === 0 && success) {
                await pinFirstComment(page);
            }
        }

        console.log(`\n👻 [GhostFleet] 评论注入完成: ${successCount}/${IGNITION_COMMENTS.length} 成功`);

        // ============================================================
        // Phase 2: SensoryObserver — APV 监控
        // ============================================================
        console.log('\n📡 [Phase 2] SensoryObserver — APV 实时监控');
        console.log('开始 3 轮感知循环 (每轮间隔 30 秒)...\n');

        for (let round = 1; round <= 3; round++) {
            console.log(`--- 感知轮次 ${round}/3 ---`);
            const metrics = await observeMetrics(page);

            console.log(`  👁️  播放量: ${metrics.views}`);
            console.log(`  💬 评论数: ${metrics.comments}`);
            console.log(`  📊 APV 评分: ${metrics.apv.toFixed(2)}`);

            if (metrics.apv >= 1.5) {
                console.log(`  🧬 ！！检测到爆款基因 (APV >= 1.5)！！触发'黄金分发'模式！`);
            } else if (metrics.apv >= 1.1) {
                console.log(`  ✅ 质量达标 (APV >= 1.1)。正常运转。`);
            } else {
                console.log(`  ⚠️ 质量低于阈值 (APV < 1.1)。建议意志重写。`);
            }

            if (round < 3) {
                console.log(`  ⏳ 30 秒后执行下一轮感知...\n`);
                await page.waitForTimeout(30000);
            }
        }

        // Final screenshot
        const screenshotPath = path.join(process.cwd(), `sensory_result_${Date.now()}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: true });
        console.log(`\n📸 最终感知截图: ${screenshotPath}`);

    } catch (error: any) {
        console.error(`\n❌ 执行异常: ${error.message}`);
        const errPath = path.join(process.cwd(), `ignite_error_${Date.now()}.png`);
        await page.screenshot({ path: errPath });
        console.log(`📸 错误截图: ${errPath}`);
    } finally {
        console.log('\n========================================');
        console.log('🎉 点火 & 感知流程完成！');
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
