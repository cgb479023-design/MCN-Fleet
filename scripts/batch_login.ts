import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { StealthProfile } from '../server/matrix/StealthProfile';
import { ProxyPool } from '../server/matrix/ProxyPool';

/**
 * 🔑 GhostFleet 批量登录脚本
 * 
 * 为每个马甲号 Profile 依次弹出有头浏览器，
 * 每个浏览器都携带独立的指纹和代理，
 * 用户在每个窗口中登录不同的Google账号。
 * 
 * 用法: npx tsx scripts/batch_login.ts [profile_count]
 */

const FLEET_DIR = path.join(process.cwd(), '.playwright-fleet');
const GHOST_PREFIX = 'GHOST';

async function batchLogin(count: number = 3) {
    console.log('========================================');
    console.log('🔑 GhostFleet 批量马甲号登录');
    console.log(`📂 Fleet 目录: ${FLEET_DIR}`);
    console.log(`👻 马甲数量: ${count}`);
    console.log('========================================\n');

    const proxyPool = new ProxyPool();

    for (let i = 1; i <= count; i++) {
        const profileId = `${GHOST_PREFIX}_${String(i).padStart(2, '0')}`;
        const profileDir = path.join(FLEET_DIR, `profile_${profileId}`);

        if (!fs.existsSync(profileDir)) {
            fs.mkdirSync(profileDir, { recursive: true });
        }

        // Generate unique fingerprint
        const fingerprint = StealthProfile.generate(profileId);
        const proxy = proxyPool.getPlaywrightProxy(profileId);

        console.log(`\n--- 马甲号 ${i}/${count}: ${profileId} ---`);
        console.log(`  🛡️ UA: ${fingerprint.userAgent.substring(0, 60)}...`);
        console.log(`  📐 分辨率: ${fingerprint.viewport.width}x${fingerprint.viewport.height}`);
        console.log(`  🌍 时区: ${fingerprint.timezone}`);
        console.log(`  🎮 WebGL: ${fingerprint.webglRenderer.substring(0, 40)}...`);
        if (proxy) console.log(`  🌐 代理: ${proxy.server}`);
        else console.log(`  🌐 代理: DIRECT (无代理)`);

        console.log(`\n  请在浏览器中登录第 ${i} 个 Google 账号。`);
        console.log('  登录完成后，直接关闭浏览器窗口。\n');

        const context = await chromium.launchPersistentContext(profileDir, {
            headless: false,
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            proxy: proxy || undefined,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
            ]
        });

        // Inject stealth scripts
        await context.addInitScript(StealthProfile.getInjectionScript(fingerprint));

        const page = await context.newPage();
        await page.goto('https://accounts.google.com/signin', { waitUntil: 'networkidle' });

        console.log(`  ✅ 浏览器已打开。等待您关闭...`);

        // Wait for user to close the browser
        await new Promise<void>((resolve) => {
            context.on('close', () => resolve());
        });

        console.log(`  🎉 马甲号 ${profileId} 授权完成！\n`);
    }

    console.log('========================================');
    console.log(`🎉 全部 ${count} 个马甲号登录完成！`);
    console.log('现在可以运行 ghostfleet_attack.ts 进行多账号评论注入。');
    console.log('========================================');
}

const count = parseInt(process.argv[2] || '3');
batchLogin(count).catch(err => {
    console.error('Fatal:', err.message);
    process.exit(1);
});
