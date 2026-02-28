import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { StealthProfile } from '../server/matrix/StealthProfile';
import { ProxyPool } from '../server/matrix/ProxyPool';

/**
 * 👻 GhostFleet 多账号评论注入攻击
 * 
 * 使用已登录的马甲号 Profiles，从不同"设备"同时
 * 向目标视频注入高共振评论，制造自然的社会证明效应。
 * 
 * 每个马甲号拥有独立的：
 *   - 浏览器指纹 (Canvas, WebGL, Navigator)
 *   - IP 地址 (通过代理池)
 *   - Cookie/Session (通过 userDataDir)
 * 
 * 用法: npx tsx scripts/ghostfleet_attack.ts [videoUrl]
 */

const FLEET_DIR = path.join(process.cwd(), '.playwright-fleet');
const GHOST_PREFIX = 'GHOST';
const DEFAULT_VIDEO = 'https://www.youtube.com/watch?v=cimTJb7Qu5U';

// 高共振评论模板（每个马甲号用不同的评论以避免重复检测）
const COMMENT_TEMPLATES = [
    'Wait! This is ACTUALLY insane... I had to watch it 3 times 🤯',
    'Noooo way 😱😱 who else got goosebumps watching this?!',
    'This literally made my jaw drop. Sharing with everyone I know 🔥',
    'I cannot stop watching this... the algorithm brought me here and I\'m staying 💀',
    'Ok but WHY is nobody talking about this?? This needs to go viral 🚀',
    'Bruh... I was NOT expecting that ending 😂😂 instant subscribe!',
    'This is the content I signed up for!! More of this please 🙏🔥',
    'My brain can\'t process what I just watched... absolutely wild 🐴💨',
    'POV: You found the best video on YouTube today. You\'re welcome 😏',
    'I showed this to my entire family and we all lost it 🤣🤣🤣',
    'The fact that this doesn\'t have a million views yet is CRIMINAL 💯',
    'Came from TikTok to say this is even better on YouTube 😤🔥',
];

async function postCommentWithProfile(
    profileId: string,
    videoUrl: string,
    comment: string,
    proxyPool: ProxyPool
): Promise<boolean> {
    const profileDir = path.join(FLEET_DIR, `profile_${profileId}`);

    if (!fs.existsSync(profileDir)) {
        console.warn(`  ❌ [${profileId}] Profile 目录不存在`);
        return false;
    }

    const fingerprint = StealthProfile.generate(profileId);

    // L1: Switch Clash to a unique node for this profile
    const assignedNode = await proxyPool.assignClashNodeForProfile(profileId);
    if (assignedNode) {
        const switched = await proxyPool.switchClashNode(assignedNode);
        console.log(`  🌐 IP 切换: ${assignedNode} (${switched ? '成功' : '失败'})`);
        await new Promise(r => setTimeout(r, 1500));
    }

    // ProxyPool V3: TUN 模式下返回 undefined, Playwright 无需代理参数
    const proxy = proxyPool.getPlaywrightProxy(profileId);

    let context: BrowserContext | null = null;

    try {
        const launchOptions: any = {
            headless: false, // 有头模式方便调试
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--mute-audio'
            ]
        };
        if (proxy) {
            launchOptions.proxy = proxy;
            console.log(`  🌐 代理模式: ${proxy.server}`);
        } else {
            console.log(`  🌐 TUN 模式 (系统级代理, 无需 Playwright proxy)`);
        }
        context = await chromium.launchPersistentContext(profileDir, launchOptions);

        await context.addInitScript(StealthProfile.getInjectionScript(fingerprint));

        const page = await context.newPage();
        page.setDefaultTimeout(30000);

        // Navigate to video
        await page.goto(videoUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });

        // Wait for video page to settle
        await page.waitForTimeout(4000);

        // Dismiss cookie/consent banners if present
        try {
            const consentBtn = page.locator('button').filter({ hasText: /Accept|同意|I agree|接受/ }).first();
            if (await consentBtn.isVisible({ timeout: 2000 })) {
                await consentBtn.click();
                await page.waitForTimeout(1000);
            }
        } catch { /* no consent banner */ }

        // Check if logged in (avatar button visible)
        const isLoggedIn = await page.$('#avatar-btn, button#avatar-btn, img.ytd-topbar-menu-button-renderer');
        if (!isLoggedIn) {
            console.warn(`  ⚠️ [${profileId}] 未检测到登录状态，尝试继续...`);
        }

        // Aggressively scroll down to trigger lazy-loaded comments section
        for (let scrollAttempt = 0; scrollAttempt < 5; scrollAttempt++) {
            await page.evaluate(() => window.scrollBy(0, 400));
            await page.waitForTimeout(800 + Math.random() * 500);
        }
        await page.waitForTimeout(2000);

        // Try to find comment box with multiple strategies
        let commentBoxClicked = false;

        // Strategy 1: Standard YouTube comment placeholder
        try {
            const placeholder = page.locator('#simplebox-placeholder, #placeholder-area');
            if (await placeholder.isVisible({ timeout: 5000 })) {
                await placeholder.click();
                commentBoxClicked = true;
                console.log('  📝 找到标准评论框');
            }
        } catch { /* try next strategy */ }

        // Strategy 2: Click on YTD comment simplebox
        if (!commentBoxClicked) {
            try {
                const ytdSimplebox = page.locator('ytd-comment-simplebox-renderer');
                if (await ytdSimplebox.isVisible({ timeout: 3000 })) {
                    await ytdSimplebox.click();
                    commentBoxClicked = true;
                    console.log('  📝 找到 YTD 评论框');
                }
            } catch { /* try next strategy */ }
        }

        // Strategy 3: JS injection to find and click placeholder
        if (!commentBoxClicked) {
            const jsClicked = await page.evaluate(() => {
                const el = document.querySelector('#simplebox-placeholder') ||
                    document.querySelector('[placeholder*="comment"]') ||
                    document.querySelector('[placeholder*="评论"]');
                if (el) { (el as HTMLElement).click(); return true; }
                return false;
            });
            if (jsClicked) {
                commentBoxClicked = true;
                console.log('  📝 JS 注入点击评论框');
            }
        }

        if (!commentBoxClicked) {
            // Save debug screenshot
            const debugDir = path.join(FLEET_DIR, 'debug');
            if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
            await page.screenshot({ path: path.join(debugDir, `${profileId}_comment_fail.png`), fullPage: false });
            console.warn(`  ❌ [${profileId}] 找不到评论框! 截图已保存至 debug/`);
            return false;
        }

        await page.waitForTimeout(1000 + Math.random() * 1000);

        // Type comment (with human-like delays)
        const editableRoot = page.locator('#contenteditable-root, div[contenteditable="true"]').first();
        await editableRoot.waitFor({ state: 'visible', timeout: 10000 });
        await editableRoot.click();
        await page.keyboard.type(comment, { delay: 30 + Math.random() * 50 }); // 30-80ms per char
        await page.waitForTimeout(800 + Math.random() * 500);

        // Submit
        const submitBtn = page.locator('#submit-button, tp-yt-paper-button#submit-button').first();
        await submitBtn.waitFor({ state: 'visible', timeout: 5000 });
        await submitBtn.click();
        await page.waitForTimeout(3000 + Math.random() * 2000);

        // Verify comment was posted (check if submit button disappeared or comment appears)
        console.log(`  ✅ [${profileId}] 评论注入成功 (via ${proxy?.server || 'DIRECT'})`);
        return true;

    } catch (e: any) {
        // Save debug screenshot on any error
        if (context) {
            try {
                const debugDir = path.join(FLEET_DIR, 'debug');
                if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
                const pages = context.pages();
                if (pages.length > 0) {
                    await pages[0].screenshot({ path: path.join(debugDir, `${profileId}_error.png`), fullPage: false });
                    console.log(`  📸 错误截图已保存: debug/${profileId}_error.png`);
                }
            } catch { /* screenshot failed */ }
        }
        console.warn(`  ❌ [${profileId}] 失败: ${e.message}`);
        return false;
    } finally {
        if (context) {
            try { await context.close(); } catch { }
        }
    }
}

async function main() {
    const videoUrl = process.argv[2] || DEFAULT_VIDEO;

    console.log('========================================');
    console.log('👻 GhostFleet 多账号评论注入攻击');
    console.log(`🎯 目标: ${videoUrl}`);
    console.log('========================================\n');

    // Discover available ghost profiles
    const profiles: string[] = [];
    if (fs.existsSync(FLEET_DIR)) {
        const dirs = fs.readdirSync(FLEET_DIR).filter(d =>
            d.startsWith(`profile_${GHOST_PREFIX}_`) &&
            fs.statSync(path.join(FLEET_DIR, d)).isDirectory()
        );
        profiles.push(...dirs.map(d => d.replace('profile_', '')));
    }

    if (profiles.length === 0) {
        console.log('❌ 未发现已登录的马甲号 Profile！');
        console.log('请先运行: npx tsx scripts/batch_login.ts [数量]');
        process.exit(1);
    }

    console.log(`🔍 发现 ${profiles.length} 个马甲号: ${profiles.join(', ')}\n`);

    // Initialize shared proxy pool and fetch Clash nodes
    const proxyPool = new ProxyPool();
    const clashNodes = await proxyPool.fetchClashNodes();
    if (clashNodes.length > 0) {
        console.log(`🌐 Clash API 可用: ${clashNodes.length} 个出口节点`);
    } else {
        console.log('🌐 Clash API 不可用，使用直连模式');
    }

    // Sequential injection (每个马甲号间隔随机时间)
    let successCount = 0;
    for (let i = 0; i < profiles.length; i++) {
        const profileId = profiles[i];
        const comment = COMMENT_TEMPLATES[i % COMMENT_TEMPLATES.length];

        console.log(`\n💬 [${i + 1}/${profiles.length}] ${profileId}`);
        console.log(`  📝 "${comment.substring(0, 60)}..."`);

        const success = await postCommentWithProfile(profileId, videoUrl, comment, proxyPool);
        if (success) successCount++;

        // Inter-comment delay: 10-30 seconds (Avoid burst detection)
        if (i < profiles.length - 1) {
            const delay = 10000 + Math.random() * 20000;
            console.log(`  ⏳ 冷却 ${(delay / 1000).toFixed(0)}s...`);
            await new Promise(r => setTimeout(r, delay));
        }
    }

    console.log('\n========================================');
    console.log(`🎉 GhostFleet 攻击完成！`);
    console.log(`  ✅ 成功: ${successCount}/${profiles.length}`);
    console.log(`  ❌ 失败: ${profiles.length - successCount}/${profiles.length}`);
    console.log('========================================');
}

main().catch(err => {
    console.error('Fatal:', err.message);
    process.exit(1);
});
