import { chromium, Page } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 🔑 GhostFleet 全自动登录脚本 (含 TOTP 2FA)
 * 
 * 依次为每个马甲号自动化完成 Google 登录：
 *   1. 输入邮箱 → 2. 输入密码 → 3. 生成并输入 2FA 验证码
 *   4. 等待登录成功 → 5. Session 持久化到独立 Profile
 * 
 * 用法: npx tsx scripts/auto_login.ts
 */

// ===== 简易 TOTP 实现 (无需外部依赖) =====
function base32Decode(input: string): Uint8Array {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (const c of cleaned) {
        bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
    }
    const bytes = new Uint8Array(Math.floor(bits.length / 8));
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(bits.substr(i * 8, 8), 2);
    }
    return bytes;
}

async function hmacSha1(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
    const cryptoKey = await globalThis.crypto.subtle.importKey(
        'raw', key.buffer as ArrayBuffer, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
    );
    const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, data.buffer as ArrayBuffer);
    return new Uint8Array(sig as ArrayBuffer);
}

async function generateTOTP(secret: string): Promise<string> {
    const key = base32Decode(secret);
    const time = Math.floor(Date.now() / 1000 / 30);
    const timeBytes = new Uint8Array(8);
    let t = time;
    for (let i = 7; i >= 0; i--) {
        timeBytes[i] = t & 0xff;
        t = Math.floor(t / 256);
    }
    const hmac = await hmacSha1(key, timeBytes);
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = (
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff)
    ) % 1000000;
    return code.toString().padStart(6, '0');
}

// ===== 主逻辑 =====
interface AccountConfig {
    profileId: string;
    email: string;
    password: string;
    totpSecret: string;
}

import { StealthProfile } from '../server/matrix/StealthProfile';

const FLEET_DIR = path.join(process.cwd(), '.playwright-fleet');

async function loginAccount(account: AccountConfig): Promise<boolean> {
    const profileDir = path.join(FLEET_DIR, `profile_${account.profileId}`);
    if (!fs.existsSync(profileDir)) {
        fs.mkdirSync(profileDir, { recursive: true });
    }

    console.log(`  📂 Profile: ${profileDir}`);

    const fingerprint = StealthProfile.generate(account.profileId);

    const context = await chromium.launchPersistentContext(profileDir, {
        headless: false, // 有头模式，方便观察
        viewport: fingerprint.viewport,
        userAgent: fingerprint.userAgent,
        locale: fingerprint.locale,
        timezoneId: fingerprint.timezone,
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-infobars',
            '--window-position=0,0',
            '--ignore-certificate-errors',
            '--ignore-certificate-errors-spki-list',
            '--disable-web-security'
        ]
    });

    // Inject evasion script
    const injectionScript = StealthProfile.getInjectionScript(fingerprint);
    await context.addInitScript(injectionScript);

    const page = await context.newPage();
    page.setDefaultTimeout(30000);

    try {
        // Step 1: Navigate to Google Sign-In using a more "organic" entry point
        console.log('  ① 导航到 Google 服务...');
        // We go to YouTube first to get standard cookies, then redirect to login. This often bypasses the strict Auth-only bot check.
        await page.goto('https://accounts.google.com/ServiceLogin?service=youtube', {
            waitUntil: 'networkidle'
        });
        await page.waitForTimeout(2000);

        // Check if already logged in
        if (page.url().includes('myaccount.google.com')) {
            console.log('  ✅ 已登录！跳过。');
            await context.close();
            return true;
        }

        // Step 2: Enter Email
        console.log(`  ② 输入邮箱: ${account.email}`);
        await page.waitForSelector('input[type="email"]', { state: 'visible', timeout: 10000 });
        await page.fill('input[type="email"]', account.email);
        await page.waitForTimeout(500);
        await page.click('#identifierNext');
        await page.waitForTimeout(3000);

        // Step 3: Enter Password
        console.log('  ③ 输入密码...');
        await page.waitForSelector('input[type="password"]', { state: 'visible', timeout: 10000 });
        await page.fill('input[type="password"]', account.password);
        await page.waitForTimeout(500);
        await page.click('#passwordNext');
        await page.waitForTimeout(3000);

        // Step 4: Handle 2FA
        console.log('  ④ 生成 TOTP 验证码...');
        const totp = await generateTOTP(account.totpSecret);

        try {
            // Wait a moment for dynamic UI to settle
            await page.waitForTimeout(2000);

            // Aggressive JS injection to find and click the Authenticator option
            // Google's 2FA popup can be highly dynamic. This bypasses Playwright Locator issues.
            const clicked = await page.evaluate(() => {
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
                let node;
                while ((node = walker.nextNode())) {
                    if (node.nodeValue?.match(/身份验证器|Authenticator|authenticator/i)) {
                        // Found the text, click its closest interactive parent
                        let parent = node.parentElement;
                        while (parent && parent.tagName !== 'DIV' && parent.tagName !== 'LI' && parent.tagName !== 'BUTTON') {
                            parent = parent.parentElement;
                        }
                        if (parent) {
                            parent.click();
                            return true;
                        }
                    }
                }

                // Fallback: look for generic "Try another way" 
                const tryAnotherWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
                let tryNode;
                while ((tryNode = tryAnotherWalker.nextNode())) {
                    if (tryNode.nodeValue?.match(/Try another way|尝试其他方式|Try a different way/i)) {
                        let parent = tryNode.parentElement;
                        while (parent && parent.tagName !== 'BUTTON' && parent.tagName !== 'DIV') {
                            parent = parent.parentElement;
                        }
                        if (parent) {
                            parent.click();
                            return 'TRY_ANOTHER_WAY';
                        }
                    }
                }
                return false;
            });

            if (clicked === true) {
                console.log('  ✅ 找到并点击了身份验证器选项 (强制 JS 注入)');
                await page.waitForTimeout(2000);
            } else if (clicked === 'TRY_ANOTHER_WAY') {
                console.log('  ⚠️ 点击了尝试其他方式...');
                await page.waitForTimeout(2000);

                // Try clicking Authenticator again
                const clickedAgain = await page.evaluate(() => {
                    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
                    let n;
                    while ((n = w.nextNode())) {
                        if (n.nodeValue?.match(/身份验证器|Authenticator|authenticator/i)) {
                            let p = n.parentElement;
                            while (p && p.tagName !== 'DIV' && p.tagName !== 'LI') p = p.parentElement;
                            if (p) { p.click(); return true; }
                        }
                    }
                    return false;
                });
                if (clickedAgain) {
                    console.log('  ✅ 找到并点击了身份验证器选项 (强制 JS 注入)');
                    await page.waitForTimeout(2000);
                } else {
                    console.log('  ❌ 找不到身份验证器选项文本');
                }
            } else {
                console.log('  ℹ️ 未检测到 2FA 选择界面，直接寻找输入框...');
            }

            // Now we should be on the actual TOTP input screen
            const totpInput = await page.waitForSelector('input[type="tel"], input[name="totpPin"], input[id="totpPin"], input[aria-label*="验证码"], input[aria-label*="code"]', {
                state: 'visible', timeout: 10000
            });

            if (totpInput) {
                await totpInput.fill(totp);
                await page.waitForTimeout(500);
                await page.click('#totpNext, button[type="submit"], button:has-text("Next"), button:has-text("下一步")');
                console.log('  ✅ 2FA 验证码已提交');
            }
        } catch (e: any) {
            console.log(`  ⚠️ 2FA 步骤异常: ${e.message}`);
            console.log('  等待 60 秒让您手动处理...');
            await page.waitForTimeout(60000);
        }

        // Step 5: Wait for login to complete
        await page.waitForTimeout(5000);
        const finalUrl = page.url();
        console.log(`  🔗 最终 URL: ${finalUrl}`);

        if (finalUrl.includes('myaccount') || (finalUrl.includes('google.com') && !finalUrl.includes('signin'))) {
            console.log('  ✅ 登录成功！Session 已持久化。');
            await context.close();
            return true;
        } else {
            console.log('  ⚠️ 登录状态不确定。等待 30 秒后继续...');
            await page.waitForTimeout(30000);
            await context.close();
            return true;
        }

    } catch (error: any) {
        console.error(`  ❌ 登录失败: ${error.message}`);
        console.log('  等待 30 秒让您手动操作...');
        await page.waitForTimeout(30000);
        await context.close();
        return false;
    }
}

async function main() {
    const configPath = path.join(process.cwd(), 'config', 'ghost_accounts.json');

    if (!fs.existsSync(configPath)) {
        console.error('❌ 未找到 config/ghost_accounts.json');
        process.exit(1);
    }

    const accounts: AccountConfig[] = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

    console.log('========================================');
    console.log('🔑 GhostFleet 全自动批量登录');
    console.log(`👻 账号数量: ${accounts.length}`);
    console.log('========================================\n');

    let successCount = 0;
    for (let i = 0; i < accounts.length; i++) {
        const acc = accounts[i];
        console.log(`\n--- [${i + 1}/${accounts.length}] ${acc.profileId}: ${acc.email} ---`);

        const success = await loginAccount(acc);
        if (success) successCount++;

        if (i < accounts.length - 1) {
            console.log('  ⏳ 5 秒后处理下一个账号...');
            await new Promise(r => setTimeout(r, 5000));
        }
    }

    console.log('\n========================================');
    console.log(`🎉 批量登录完成！ ${successCount}/${accounts.length} 成功`);
    console.log('========================================');

    // Security reminder
    console.log('\n⚠️ 安全提醒: 请删除 config/ghost_accounts.json');
}

main().catch(err => {
    console.error('Fatal:', err.message);
    process.exit(1);
});
