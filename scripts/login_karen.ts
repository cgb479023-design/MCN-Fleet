import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 物理授权脚本：启动有头浏览器供用户手动登录 Google/YouTube。
 * 登录成功后，Session/Cookie 会被持久化到 profile_KAREN_AI 目录，
 * 之后所有无头操作都可以复用此授权状态。
 *
 * 使用方法：运行后在弹出的浏览器中手动登录 Google 账号，
 * 然后导航到 YouTube Studio 确认已登录，最后关闭浏览器即可。
 */
async function loginKaren() {
    const profileId = 'KAREN_AI';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${profileId}`);
    const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

    console.log('========================================');
    console.log('🔑 KAREN_AI 物理授权启动');
    console.log(`📂 Profile 目录: ${userDataDir}`);
    console.log(`🌐 浏览器: Microsoft Edge`);
    console.log('========================================');
    console.log('');
    console.log('即将打开 Edge 浏览器窗口...');
    console.log('请在浏览器中完成以下操作：');
    console.log('  1. 登录您的 Google 账号');
    console.log('  2. 访问 https://studio.youtube.com/ 确认已登录');
    console.log('  3. 完成后直接关闭浏览器窗口');
    console.log('');

    const context = await chromium.launchPersistentContext(userDataDir, {
        headless: false, // 有头模式 - 用户可见
        executablePath: fs.existsSync(EDGE_PATH) ? EDGE_PATH : undefined,
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--disable-setuid-sandbox',
        ]
    });

    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/', { waitUntil: 'networkidle' });

    console.log('✅ 浏览器已打开，请手动登录 Google 账号。');
    console.log('⏳ 等待您关闭浏览器...');

    // 等待用户关闭浏览器
    await new Promise<void>((resolve) => {
        context.on('close', () => {
            resolve();
        });
    });

    console.log('');
    console.log('========================================');
    console.log('🎉 授权完成！Session 已持久化。');
    console.log('现在可以执行无头上传操作了。');
    console.log('========================================');
}

loginKaren().catch(err => {
    console.error('授权失败:', err.message);
    process.exit(1);
});
