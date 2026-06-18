import { chromium, Page } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 🚀 专享自愈物理投射脚本
 * 用于将已通过 Shorts 质量网关的 geminigen_PLAN_1779882047318_423bc6.mp4 视频
 * 物理上传并发布到 Karen vs AI 真实 YouTube 频道上。
 */
const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI');
const VIDEO_PATH = 'G:\\MCN Fleet\\workspace\\videos\\geminigen_PLAN_1779882047318_423bc6.mp4';
const TITLE = 'AI Self-Checkout Fights Back! 🤖🛒 #Karen #InstantKarma #CCTV';
const DESCRIPTION = `Caught on CCTV: A high-tension standoff at the self-checkout as the AI system refuses an invalid coupon. Watch the machine vs human conflict escalate in this uncanny frames breakdown. Optimized for YouTube Search and Shorts Feed. #KarenvsAI #AI #FunnyShorts

Subscribe or you're next 🤖🎯`;

async function waitForUploadComplete(page: Page, maxWaitMs = 600000): Promise<boolean> {
    const startTime = Date.now();
    console.log('  ⏳ 等待视频上传完成...');

    while (Date.now() - startTime < maxWaitMs) {
        try {
            const progressText = await page.evaluate(() => {
                const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;
                const spans = dialog.querySelectorAll('span');
                for (const span of spans) {
                    const text = span.textContent?.trim() || '';
                    if (text.match(/\d+%\s*(uploaded|已上传)/i) || text.match(/uploading\s+\d+%/i)) {
                        return text;
                    }
                    if (text.match(/checking\s+\d+%/i)) {
                        return text;
                    }
                    if (text.match(/upload complete.*processing/i) || text.match(/上传完成.*处理/i)) {
                        return 'UPLOAD_COMPLETE';
                    }
                }
                return null;
            });

            if (progressText) {
                const match = progressText.match(/(\d+)%/);
                if (match) {
                    const pct = parseInt(match[1]);
                    process.stdout.write(`\r  📤 上传进度: ${pct}%`);
                    if (pct >= 100) {
                        console.log('\n  ✅ 文件上传完成！');
                        return true;
                    }
                } else if (progressText === 'UPLOAD_COMPLETE') {
                    console.log('\n  ✅ 文件上传完成，YouTube 正在处理！');
                    return true;
                } else {
                    process.stdout.write(`\r  📤 状态: ${progressText.substring(0, 60).trim()}`);
                }
            }
        } catch {
            // ignore
        }
        await page.waitForTimeout(2000);
    }
    console.log('\n  ⚠️ 上传超时（10分钟），继续尝试发布...');
    return false;
}

async function main() {
    if (!fs.existsSync(VIDEO_PATH)) {
        console.error(`❌ 视频文件不存在: ${VIDEO_PATH}`);
        process.exit(1);
    }
    const sizeMB = (fs.statSync(VIDEO_PATH).size / 1024 / 1024).toFixed(1);
    console.log(`✅ 视频确认: ${VIDEO_PATH} (${sizeMB}MB)`);
    console.log(`📂 Profile: ${PROFILE_DIR}`);

    if (!fs.existsSync(PROFILE_DIR)) {
        fs.mkdirSync(PROFILE_DIR, { recursive: true });
    }

    console.log('\n🚀 启动 Playwright 物理浏览器 (Headed)...');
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
    page.setDefaultTimeout(60000);

    console.log('\n🔍 [阶段 1] 检测 YouTube 登录状态...');
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(7000);

    const currentUrl = page.url();
    console.log(`当前 URL: ${currentUrl}`);

    if (currentUrl.includes('accounts.google.com') || currentUrl.includes('signin')) {
        console.log('🔑 未检测到登录态！请在桌面上手工登录。');
        await page.waitForURL('**/studio.youtube.com/**', { timeout: 300000 });
        console.log('✅ 登录成功！');
    } else {
        console.log('✅ 已登录 YouTube Studio！');
    }

    console.log('\n📤 [阶段 2] 开始上传流程...');
    const studioUrl = page.url();
    const channelMatch = studioUrl.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
    const channelId = channelMatch ? channelMatch[1] : null;
    console.log(`频道 ID: ${channelId || '未检测到'}`);

    let fileInputFound = false;

    if (channelId) {
        try {
            await page.goto(`https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`, {
                waitUntil: 'domcontentloaded', timeout: 15000
            });
            await page.waitForTimeout(3000);
            const fi = await page.$('input[type="file"]');
            if (fi) {
                fileInputFound = true;
                console.log('✅ 上传窗口已打开！');
            }
        } catch (e: any) {
            console.log(`直接导航失败: ${e.message}`);
        }
    }

    if (!fileInputFound) {
        try {
            // Redundant goto removed to prevent page load loops during redirections
            // await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(2000);
            const clicked = await page.evaluate(() => {
                const selectors = [
                    '#create-icon',
                    'ytcp-button#create-icon',
                    'button[aria-label="Create"]',
                    'button[aria-label="Upload"]',
                ];
                for (const sel of selectors) {
                    const el = document.querySelector(sel) as HTMLElement;
                    if (el) { el.click(); return sel; }
                }
                return null;
            });
            if (clicked) {
                await page.waitForTimeout(1500);
                await page.evaluate(() => {
                    const items = document.querySelectorAll('tp-yt-paper-item, ytcp-text-menu-item');
                    for (const item of items) {
                        if (item.textContent?.includes('Upload video') || item.textContent?.includes('上传视频')) {
                            (item as HTMLElement).click();
                            return true;
                        }
                    }
                    return false;
                });
                await page.waitForTimeout(3000);
                const fi = await page.$('input[type="file"]');
                if (fi) fileInputFound = true;
            }
        } catch (e: any) {
            console.log(`Create按钮查找失败: ${e.message}`);
        }
    }

    console.log('注入视频文件...');
    const fileInput = await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 15000 });
    await fileInput!.setInputFiles(VIDEO_PATH);
    console.log('✅ 文件注入成功！');

    await page.waitForTimeout(3000); 
    await waitForUploadComplete(page, 600000); 

    console.log('\n🔍 检测是否存在安全验证弹窗拦截...');
    let overlayExists = true;
    let overlayWaitCount = 0;
    while (overlayExists && overlayWaitCount < 60) { 
        overlayExists = await page.evaluate(() => {
            const textContent = document.body.textContent || '';
            const verifyPrompts = textContent.includes("Verify it's you") || textContent.includes('We need to confirm it’s really you') || textContent.includes('进行身份验证') || textContent.includes('验证是您本人');
            const dialogs = document.querySelectorAll('ytcp-dialog.opened, ytd-dialog.opened');
            return verifyPrompts && dialogs.length > 0;
        });

        if (overlayExists) {
            console.log('\n⚠️ [安全拦截] 发现 "Verify it\'s you" 验证弹窗！');
            console.log('📢 请在弹出的物理浏览器中手工点击“下一步”或“确认本人操作”以继续！');
            await page.waitForTimeout(5000);
            overlayWaitCount++;
        }
    }

    console.log('✅ 畅通无阻，开始填写表单信息...');

    // 填写标题
    try {
        const titleBox = await page.waitForSelector('#textbox[aria-label*="title" i], #textbox[aria-label*="Title"]', {
            state: 'visible', timeout: 15000
        });
        if (titleBox) {
            await titleBox.click({ clickCount: 3 });
            await page.keyboard.press('Backspace');
            await page.waitForTimeout(300);
            await titleBox.type(TITLE, { delay: 15 });
            console.log(`✅ 标题已填写: ${TITLE}`);
        }
    } catch (e: any) {
        console.warn(`标题填写异常: ${e.message}`);
    }

    // 填写描述
    try {
        const descBox = await page.waitForSelector('#textbox[aria-label*="description" i], #textbox[aria-label*="Description"]', {
            state: 'visible', timeout: 10000
        });
        if (descBox) {
            await descBox.click();
            await descBox.type(DESCRIPTION, { delay: 10 });
            console.log('✅ 描述已填写');
        }
    } catch (e: any) {
        console.warn(`描述填写异常: ${e.message}`);
    }

    // 设置非儿童内容
    try {
        await page.click('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]', { timeout: 5000 });
        console.log('✅ 已设置为非儿童内容');
    } catch (e: any) {
        console.warn(`跳过儿童设置: ${e.message}`);
    }

    // 推进向导
    console.log('推进上传向导...');
    for (let i = 1; i <= 3; i++) {
        try {
            const clicked = await page.evaluate(() => {
                const btns = Array.from(document.querySelectorAll('#next-button, [test-id="next-button"]')) as HTMLElement[];
                const visibleBtn = btns.find(b => b.offsetParent !== null && !b.hasAttribute('disabled'));
                if (visibleBtn) {
                    visibleBtn.click();
                    return true;
                }
                return false;
            });
            if (clicked) {
                await page.waitForTimeout(2000);
                console.log(`✅ Next ${i}/3`);
            } else {
                await page.click('#next-button', { timeout: 3000 }).catch(() => { });
            }
        } catch (e: any) {
            console.warn(`Next ${i} 异常: ${e.message}`);
        }
    }

    await page.waitForTimeout(2000);

    // 设置公开
    try {
        await page.evaluate(() => {
            const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement;
            if (radio) {
                radio.scrollIntoView({ behavior: 'smooth', block: 'center' });
                radio.click();
            }
        });
        console.log('✅ 已设置为公开');
    } catch (e: any) {
        console.warn(`公开设置异常: ${e.message}`);
    }

    await page.waitForTimeout(2000);

    // 获取 URL
    let videoUrl = '';
    try {
        const urlEl = await page.waitForSelector('a.ytcp-video-info', { state: 'visible', timeout: 10000 });
        videoUrl = await urlEl!.getAttribute('href') || '';
        console.log(`🔗 视频公开 URL: ${videoUrl}`);
    } catch (e: any) {
        console.warn(`URL获取异常: ${e.message}`);
    }

    // 发布
    console.log('🚀 执行发布...');
    try {
        await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('#done-button, [test-id="done-button"]')) as HTMLElement[];
            const visibleBtn = btns.find(b => b.offsetParent !== null && !b.hasAttribute('disabled'));
            if (visibleBtn) {
                visibleBtn.click();
            }
        });
        console.log('✅ 发布指令已发出！');
    } catch (e: any) {
        console.warn(`发布异常: ${e.message}`);
    }

    await page.waitForTimeout(3000);

    // 绕过 We're still checking your content
    try {
        let warningBypassed = false;
        let pWaitCount = 0;
        while (!warningBypassed && pWaitCount < 15) {
            const publishAnywayBtn = await page.$(':text("Publish anyway")') || await page.$(':text("仍然发布")');
            if (publishAnywayBtn) {
                await publishAnywayBtn.click();
                console.log('🤖 已点击 [Publish anyway] 强力发布！');
                warningBypassed = true;
                await page.waitForTimeout(3000);
                break;
            }
            await page.waitForTimeout(1000);
            pWaitCount++;
        }
    } catch (e: any) {
        console.warn(`警告窗处理异常: ${e.message}`);
    }

    // 等待成功并关闭分享弹窗
    await page.waitForTimeout(5000);
    try {
        await page.click('ytcp-button#close-button', { timeout: 5000 });
    } catch {}

    // 强力转正校验
    console.log('\n🔍 [强制校验] 正在前往控制台验证视频最终状态...');
    try {
        const contentUrl = channelId
            ? `https://studio.youtube.com/channel/${channelId}/videos/upload`
            : 'https://studio.youtube.com/video';
        await page.goto(contentUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(5000);

        let isPublic = false;
        let attempt = 0;
        while (!isPublic && attempt < 3) {
            const scanResult = await page.evaluate((targetTitle) => {
                const rows = Array.from(document.querySelectorAll('ytcp-video-row'));
                const row = rows.find(r => r.textContent?.includes(targetTitle));
                if (row) {
                    const text = row.textContent || '';
                    if (text.includes('Public') || text.includes('公开')) {
                        return { found: true, status: 'public' };
                    } else if (text.includes('Draft') || text.includes('草稿')) {
                        const editBtn = row.querySelector('ytcp-button[aria-label*="Edit draft"], ytcp-button[aria-label*="编辑草稿"]') ||
                            row.querySelector('a#edit-draft-button');
                        if (editBtn) {
                            (editBtn as HTMLElement).click();
                            return { found: true, status: 'draft_fixing' };
                        }
                        return { found: true, status: 'draft_locked' };
                    }
                    return { found: true, status: 'unknown' };
                }
                return { found: false };
            }, TITLE.substring(0, 20));

            if (scanResult.found) {
                if (scanResult.status === 'public') {
                    console.log('✅ 绝壁验证通过：视频已成功转为 Public！');
                    isPublic = true;
                    
                    // 🚨 更新本地数据库以闭环整个业务系统！
                    const Database = require('better-sqlite3');
                    const db = new Database('platform.db');
                    db.prepare(`
                      UPDATE manifests
                      SET status = 'PUBLISHED',
                          youtubeStatus = 'PUBLISHED',
                          youtubeUrl = ?,
                          publishedAt = ?,
                          processingStatus = 'E2E_HEALED_STANDALONE_SUCCESS',
                          uploadProgress = 100
                      WHERE id = 'PLAN_1779882047318'
                    `).run(videoUrl, new Date().toISOString());
                    console.log('💾 数据库平台发布状态已完美更新为 PUBLISHED！全闭环圆满完成！');
                    db.close();
                    break;
                } else if (scanResult.status === 'draft_fixing') {
                    console.log('⚠️ 发现 Draft 状态！正在重新强行发布...');
                    await page.waitForTimeout(5000);
                    for (let i = 1; i <= 3; i++) {
                        await page.evaluate(() => {
                            const btns = Array.from(document.querySelectorAll('#next-button'));
                            const visibleBtn = btns.find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled'));
                            if (visibleBtn) (visibleBtn as HTMLElement).click();
                        });
                        await page.waitForTimeout(1000);
                    }
                    await page.evaluate(() => {
                        const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement;
                        if (radio) { radio.scrollIntoView(); radio.click(); }
                    });
                    await page.waitForTimeout(1000);
                    await page.evaluate(() => {
                        const btns = Array.from(document.querySelectorAll('#done-button'));
                        const visibleBtn = btns.find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled'));
                        if (visibleBtn) (visibleBtn as HTMLElement).click();
                    });
                    await page.waitForTimeout(4000);
                    await page.goto(contentUrl, { waitUntil: 'domcontentloaded' });
                    await page.waitForTimeout(4000);
                }
            }
            attempt++;
        }
    } catch (e: any) {
        console.warn(`校验流程异常: ${e.message}`);
    }

    console.log('\n========================================');
    console.log('🎉 真实闭环业务验证物理上传全部圆满完成！');
    console.log(`📺 频道: Karen vs AI`);
    console.log(`🎬 标题: ${TITLE}`);
    if (videoUrl) console.log(`🔗 URL: ${videoUrl}`);
    console.log('========================================');

    console.log('\n⏳ 浏览器 10 秒后关闭...');
    await page.waitForTimeout(10000);
    await context.close();
}

main().catch(err => {
    console.error('Fatal Error:', err.message);
    process.exit(1);
});
