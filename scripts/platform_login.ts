/**
 * 三平台登录脚本 — 打开 Google Flow / Geminigen / SeeDance 的持久化浏览器
 * 用户手动登录后，会话将保存在对应的 .playwright-fleet/profile_* 目录中
 * 
 * Usage: npx tsx scripts/platform_login.ts [platform]
 *   platform: 'flow' | 'geminigen' | 'seedance' | 'all' (default: all)
 */
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const PLATFORMS = {
    flow: {
        name: 'Google Flow',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GOOGLE_FLOW'),
        loginUrl: 'https://labs.google/fx/tools/flow',
        emoji: '🎬'
    },
    geminigen: {
        name: 'Geminigen (Veo 3.1)',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN'),
        loginUrl: 'https://geminigen.ai/veo',
        emoji: '🧬'
    },
    seedance: {
        name: 'SeeDance 即梦 2.0',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE'),
        loginUrl: 'https://xyq.jianying.com/home?tab_name=home',
        emoji: '💃'
    }
};

async function openPlatform(key: string) {
    const platform = PLATFORMS[key as keyof typeof PLATFORMS];
    if (!platform) {
        console.error(`❌ Unknown platform: ${key}`);
        return null;
    }

    // Ensure profile directory exists
    if (!fs.existsSync(platform.profileDir)) {
        fs.mkdirSync(platform.profileDir, { recursive: true });
    }

    console.log(`\n${platform.emoji} 正在打开 ${platform.name}...`);
    console.log(`   📂 Profile: ${platform.profileDir}`);
    console.log(`   🔗 URL: ${platform.loginUrl}`);

    const context = await chromium.launchPersistentContext(platform.profileDir, {
        headless: false, // 必须可见，用户需要手动登录
        viewport: { width: 1280, height: 800 },
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
        ]
    });

    const page = await context.newPage();
    await page.goto(platform.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    console.log(`   ✅ ${platform.name} 已打开！请在浏览器中完成登录。`);

    return { context, page, platform };
}

async function main() {
    const target = process.argv[2] || 'all';

    console.log('╔══════════════════════════════════════════════╗');
    console.log('║  🚀 MCN Fleet — 三平台登录工具               ║');
    console.log('║  登录后关闭此终端即可，会话将自动保存         ║');
    console.log('╚══════════════════════════════════════════════╝');

    const sessions: any[] = [];

    if (target === 'all') {
        for (const key of Object.keys(PLATFORMS)) {
            try {
                const session = await openPlatform(key);
                if (session) sessions.push(session);
                // 间隔 2 秒，避免同时弹出太多窗口
                await new Promise(r => setTimeout(r, 2000));
            } catch (err: any) {
                console.error(`   ❌ ${key} 打开失败: ${err.message}`);
            }
        }
    } else {
        const session = await openPlatform(target);
        if (session) sessions.push(session);
    }

    if (sessions.length === 0) {
        console.error('\n❌ 没有成功打开任何平台。');
        process.exit(1);
    }

    console.log('\n' + '='.repeat(50));
    console.log(`📋 已打开 ${sessions.length} 个平台窗口：`);
    sessions.forEach(s => console.log(`   ${s.platform.emoji} ${s.platform.name}`));
    console.log('='.repeat(50));
    console.log('\n⏳ 请在每个浏览器中完成登录...');
    console.log('   登录完成后，按 Ctrl+C 关闭此脚本。');
    console.log('   会话将自动保存到各自的 Profile 目录中。\n');

    // Keep alive until user presses Ctrl+C
    process.on('SIGINT', async () => {
        console.log('\n🔒 正在保存所有会话并关闭浏览器...');
        for (const session of sessions) {
            try {
                await session.context.close();
                console.log(`   ✅ ${session.platform.name} 会话已保存`);
            } catch { /* ignore */ }
        }
        console.log('\n✅ 所有会话已保存！下次运行时将自动使用已登录的身份。');
        process.exit(0);
    });

    // Keep the process alive
    await new Promise(() => { });
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
