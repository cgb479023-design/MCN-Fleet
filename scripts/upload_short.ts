import { chromium, Page } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 🔥 两阶段物理投射脚本 (V2 - 带上传进度轮询)
 * 阶段 1: 有头浏览器 - 用户手动登录 Google (如果尚未登录)
 * 阶段 2: 自动上传视频到 YouTube Shorts (等待上传 100% 完成后再发布)
 */
const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI');
const VIDEO_PATH = 'H:\\horse.mp4';
const TITLE = 'Wait! This Horse Did Something IMPOSSIBLE 🐴 #shorts';
const DESCRIPTION = `Stop scrolling! You won't believe what this horse just did... This is the most insane horse moment ever captured on camera! 🔥

#shorts #horse #viral #amazing #animals #KarenVsAI`;

/**
 * 等待上传进度到 100%
 * YouTube Studio 的上传进度在 .progress-label 或 span 中显示百分比
 */
async function waitForUploadComplete(page: Page, maxWaitMs = 600000): Promise<boolean> {
    const startTime = Date.now();
    console.log('  ⏳ 等待文件上传完成...');

    while (Date.now() - startTime < maxWaitMs) {
        try {
            // Try multiple selectors for upload progress, strictly within the upload dialog
            const progressText = await page.evaluate(() => {
                const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;

                // ONLY look for the actual upload percentage text
                // DO NOT use .progress-label or ytcp-video-upload-progress
                // Those contain processing status that triggers false positives!
                const spans = dialog.querySelectorAll('span');
                for (const span of spans) {
                    const text = span.textContent?.trim() || '';

                    // Match "XX% uploaded" or "Uploading XX%" patterns only
                    if (text.match(/\d+%\s*(uploaded|已上传)/i) || text.match(/uploading\s+\d+%/i)) {
                        return text;
                    }

                    // Match footer bar: "Checking XX% ... N minutes left"
                    if (text.match(/checking\s+\d+%/i)) {
                        return text;
                    }

                    // Match "Upload complete ... Processing will begin shortly"
                    if (text.match(/upload complete.*processing/i) || text.match(/上传完成.*处理/i)) {
                        return 'UPLOAD_COMPLETE';
                    }
                }

                return null;
            });

            if (progressText) {
                // Extract percentage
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
            // Page may be transitioning, ignore errors
        }

        await page.waitForTimeout(2000);
    }

    console.log('\n  ⚠️ 上传超时（10分钟），继续尝试发布...');
    return false;
}

async function main() {
    // Verify video
    if (!fs.existsSync(VIDEO_PATH)) {
        console.error(`❌ 视频文件不存在: ${VIDEO_PATH}`);
        process.exit(1);
    }
    const sizeMB = (fs.statSync(VIDEO_PATH).size / 1024 / 1024).toFixed(1);
    console.log(`✅ 视频确认: ${VIDEO_PATH} (${sizeMB}MB)`);
    console.log(`📂 Profile: ${PROFILE_DIR}`);

    // Ensure profile dir exists
    if (!fs.existsSync(PROFILE_DIR)) {
        fs.mkdirSync(PROFILE_DIR, { recursive: true });
    }

    // Launch with ISOLATED profile (not system Chrome)
    console.log('\n🚀 启动 Playwright 隔离浏览器...');
    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless: false, // Must be false so user can solve the Verify popup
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

    // ============================================================
    // 阶段 1: 检测是否已登录 YouTube Studio
    // ============================================================
    console.log('\n🔍 [阶段 1] 检测 YouTube 登录状态...');
    await page.goto('https://studio.youtube.com/', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    const currentUrl = page.url();
    console.log(`当前 URL: ${currentUrl}`);

    if (currentUrl.includes('accounts.google.com') || currentUrl.includes('signin')) {
        console.log('');
        console.log('========================================');
        console.log('🔑 未检测到登录态！');
        console.log('请在弹出的浏览器中登录 KarenVsAI 的 Google 账号。');
        console.log('登录成功后，等待页面跳转到 YouTube Studio。');
        console.log('========================================');

        console.log('⏳ 等待您完成登录 (最长 5 分钟)...');
        try {
            await page.waitForURL('**/studio.youtube.com/**', { timeout: 300000 });
            console.log('✅ 登录成功！已进入 YouTube Studio。');
            await page.waitForTimeout(3000);
        } catch (e) {
            console.error('❌ 登录超时。请重试。');
            await context.close();
            process.exit(1);
        }
    } else {
        console.log('✅ 已登录 YouTube Studio！');
    }

    // ============================================================
    // 阶段 2: 自动上传视频
    // ============================================================
    console.log('\n📤 [阶段 2] 开始上传流程...');

    // Navigate to Studio
    console.log('导航到 YouTube Studio...');
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    // Extract channel ID from current URL for direct upload navigation
    const studioUrl = page.url();
    const channelMatch = studioUrl.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
    const channelId = channelMatch ? channelMatch[1] : null;
    console.log(`频道 ID: ${channelId || '未检测到'}`);

    let fileInputFound = false;

    // Strategy 1: Navigate directly to upload page
    if (channelId) {
        console.log('策略 1: 直接导航到上传页面...');
        try {
            await page.goto(`https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`, {
                waitUntil: 'domcontentloaded', timeout: 15000
            });
            await page.waitForTimeout(3000);

            // Check if file input appeared
            const fi = await page.$('input[type="file"]');
            if (fi) {
                fileInputFound = true;
                console.log('✅ 策略 1 成功: 上传页面已打开！');
            }
        } catch (e: any) {
            console.log(`策略 1 失败: ${e.message}`);
        }
    }

    // Strategy 2: JavaScript to find and click Create button
    if (!fileInputFound) {
        console.log('策略 2: JS 点击 Create 按钮...');
        try {
            await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(2000);

            // Use JS to find the "Create" or "Upload" button
            const clicked = await page.evaluate(() => {
                // Look for any button with upload/create icon or text
                const selectors = [
                    '#create-icon',
                    'ytcp-button#create-icon',
                    '#upload-icon',
                    'button[aria-label="Create"]',
                    'button[aria-label="Upload"]',
                    'button[aria-label="Upload videos"]',
                    'ytcp-icon-button#create-icon',
                ];
                for (const sel of selectors) {
                    const el = document.querySelector(sel) as HTMLElement;
                    if (el) { el.click(); return sel; }
                }

                // TreeWalker: find by text content
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
                while (walker.nextNode()) {
                    const node = walker.currentNode as HTMLElement;
                    const text = node.textContent?.trim() || '';
                    const ariaLabel = node.getAttribute('aria-label') || '';
                    if ((text === 'Create' || text === 'CREATE' || ariaLabel === 'Create') &&
                        (node.tagName === 'BUTTON' || node.tagName === 'YTCP-BUTTON' || node.tagName === 'YT-ICON-BUTTON' || node.role === 'button')) {
                        node.click();
                        return `TreeWalker: ${node.tagName}[${text}]`;
                    }
                }
                return null;
            });

            if (clicked) {
                console.log(`  找到并点击了: ${clicked}`);
                await page.waitForTimeout(1500);

                // Now click "Upload videos" from dropdown
                const uploadClicked = await page.evaluate(() => {
                    const items = document.querySelectorAll('tp-yt-paper-item, ytcp-text-menu-item');
                    for (const item of items) {
                        if (item.textContent?.includes('Upload video') || item.textContent?.includes('上传视频')) {
                            (item as HTMLElement).click();
                            return true;
                        }
                    }
                    return false;
                });

                if (uploadClicked) {
                    console.log('  ✅ 点击了 "Upload videos"');
                    await page.waitForTimeout(3000);
                    const fi = await page.$('input[type="file"]');
                    if (fi) fileInputFound = true;
                }
            }
        } catch (e: any) {
            console.log(`策略 2 失败: ${e.message}`);
        }
    }

    // Strategy 3: Use fileChooser event
    if (!fileInputFound) {
        console.log('策略 3: 使用 fileChooser 事件...');
        try {
            // Navigate to upload URL via the studio endpoint
            const uploadUrl = channelId
                ? `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`
                : 'https://www.youtube.com/upload';
            await page.goto(uploadUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
            await page.waitForTimeout(3000);

            const fi = await page.$('input[type="file"]');
            if (fi) {
                fileInputFound = true;
                console.log('✅ 策略 3 成功！');
            } else {
                // Try clicking the big upload area
                const bigButton = await page.evaluate(() => {
                    const btns = document.querySelectorAll('ytcp-button, button');
                    for (const btn of btns) {
                        if (btn.textContent?.includes('SELECT FILE') || btn.textContent?.includes('选择文件') ||
                            btn.id === 'select-files-button') {
                            (btn as HTMLElement).click();
                            return true;
                        }
                    }
                    return false;
                });
                if (bigButton) {
                    await page.waitForTimeout(2000);
                    const fi2 = await page.$('input[type="file"]');
                    if (fi2) fileInputFound = true;
                }
            }
        } catch (e: any) {
            console.log(`策略 3 失败: ${e.message}`);
        }
    }

    // Upload file
    console.log('注入视频文件...');
    try {
        const fileInput = await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 15000 });
        await fileInput!.setInputFiles(VIDEO_PATH);
        console.log(`✅ 文件已注入: ${VIDEO_PATH} (${sizeMB}MB)`);
    } catch (e: any) {
        console.error(`❌ 文件注入失败: ${e.message}`);
        const screenshotPath = `upload_error_${Date.now()}.png`;
        await page.screenshot({ path: screenshotPath });
        console.log(`📸 错误截图: ${screenshotPath}`);
        console.log('浏览器保持开启，请手动操作。5 分钟后自动关闭。');
        await page.waitForTimeout(300000);
        await context.close();
        process.exit(1);
    }


    // ============================================================
    // 🔥 关键修复: 等待上传进度到 100%
    // ============================================================
    await page.waitForTimeout(3000); // Wait for upload dialog to render
    await waitForUploadComplete(page, 600000); // 最长等 10 分钟

    // ============================================================
    // 🛡️ 拦截安全验证弹窗 ("Verify it's you" / overlay backdrop)
    // ============================================================
    console.log('\n🔍 检测是否有安全验证弹窗拦截...');
    let overlayExists = true;
    let overlayWaitCount = 0;
    while (overlayExists && overlayWaitCount < 60) { // wait up to 5 minutes
        overlayExists = await page.evaluate(() => {
            // Check for the specific "Verify it's you" dialog or blocking backdrop
            const textContent = document.body.textContent || '';
            const verifyPrompts = textContent.includes("Verify it's you") || textContent.includes('We need to confirm it’s really you');
            const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop.opened');

            // If there's a backdrop but it's just the upload dialog itself, that's fine. 
            // We need to check if there are MULTIPLE dialogs or a specific verify iframe.
            const dialogs = document.querySelectorAll('ytcp-dialog.opened, ytd-dialog.opened');

            return verifyPrompts && dialogs.length > 0;
        });

        if (overlayExists) {
            console.log('\n⚠️ [安全拦截] 发现 "Verify it\'s you" 验证弹窗！尝试自动点击...');

            try {
                // Try to auto-click the Next/Verify button inside the dialog
                const autoClicked = await page.evaluate(() => {
                    const dialogs = document.querySelectorAll('ytcp-dialog.opened, ytd-dialog.opened, ytp-verify-dialog');
                    for (const dialog of dialogs) {
                        const btns = dialog.querySelectorAll('ytcp-button, button, [role="button"]');
                        for (const btn of btns) {
                            const text = btn.textContent?.trim().toLowerCase() || '';
                            const label = btn.getAttribute('aria-label')?.toLowerCase() || '';
                            if (text.includes('next') || text === 'verify' || label.includes('next') || text.includes('下一步') || text.includes('验证')) {
                                (btn as HTMLElement).click();
                                return true;
                            }
                        }
                    }

                    // Fallback generic search
                    const allBtns = Array.from(document.querySelectorAll('ytcp-button:not([disabled]), button:not([disabled]), [role="button"]')) as HTMLElement[];
                    for (const btn of allBtns) {
                        if (btn.offsetParent !== null) { // is visible
                            const text = btn.textContent?.trim().toLowerCase() || '';
                            if (text === 'next' || text === 'verify') {
                                btn.click();
                                return true;
                            }
                        }
                    }
                    return false;
                });

                if (autoClicked) {
                    console.log('🤖 已自动点击验证弹窗的 Next/Verify 按钮！');
                    await page.waitForTimeout(3000); // Wait for transition
                } else {
                    console.log(`⚠️ 自动点击未找到按钮，请手动处理 (剩余时间: ${(60 - overlayWaitCount) * 5} 秒)`);
                    await page.waitForTimeout(5000);
                }
            } catch (e: any) {
                console.log(`⚠️ 自动处理弹窗异常: ${e.message}`);
                await page.waitForTimeout(5000);
            }
            overlayWaitCount++;
        }
    }

    if (overlayWaitCount > 0) {
        console.log('✅ 验证弹窗已消失，继续执行！');
        await page.waitForTimeout(2000);
    } else {
        console.log('✅ 畅通无阻，无弹窗拦截。');
    }

    // Fill Title
    console.log('\n填写标题...');
    try {
        const titleBox = await page.waitForSelector('#textbox[aria-label*="title" i], #textbox[aria-label*="Title"]', {
            state: 'visible', timeout: 15000
        });
        if (titleBox) {
            await titleBox.click({ clickCount: 3 }); // Select all existing text
            await page.keyboard.press('Backspace');
            await page.waitForTimeout(300);
            await titleBox.type(TITLE, { delay: 15 });
            console.log(`✅ 标题: ${TITLE}`);
        }
    } catch (e: any) {
        console.warn(`⚠️ 标题设置异常: ${e.message}`);
    }

    // Fill Description
    console.log('填写描述...');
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
        console.warn(`⚠️ 描述设置异常: ${e.message}`);
    }

    // Set Not Made For Kids
    console.log('设置非儿童内容...');
    try {
        await page.click('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]', { timeout: 5000 });
        console.log('✅ 已设置为非儿童内容');
    } catch (e: any) {
        console.warn(`⚠️ 跳过儿童内容设置: ${e.message}`);
    }

    // Click Next 3 times (Details → Video Elements → Checks → Visibility)
    console.log('推进上传向导...');
    for (let i = 1; i <= 3; i++) {
        try {
            // Use JS to find the active Next button (it changes IDs/states)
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
                console.log(`⚠️ Next ${i}/3 未找到可用按钮`);
                // Fallback attempt
                await page.click('#next-button', { timeout: 3000 }).catch(() => { });
            }
        } catch (e: any) {
            console.warn(`⚠️ Next ${i} 异常: ${e.message}`);
        }
    }

    await page.waitForTimeout(2000);

    // Set Visibility to Public
    console.log('设置公开...');
    try {
        const publicSet = await page.evaluate(() => {
            const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement;
            if (radio) {
                radio.scrollIntoView({ behavior: 'smooth', block: 'center' });
                radio.click();
                return true;
            }
            return false;
        });

        if (publicSet) {
            console.log('✅ 已设置为公开');
        } else {
            console.warn('⚠️ 未找到公开设置按钮');
        }
    } catch (e: any) {
        console.warn(`⚠️ 可见性设置异常: ${e.message}`);
    }

    await page.waitForTimeout(2000);

    // Get Video URL
    let videoUrl = '';
    try {
        const urlEl = await page.waitForSelector('a.ytcp-video-info', { state: 'visible', timeout: 10000 });
        videoUrl = await urlEl!.getAttribute('href') || '';
        console.log(`🔗 视频 URL: ${videoUrl}`);
    } catch (e: any) {
        console.warn(`⚠️ 视频URL获取失败: ${e.message}`);
    }

    // Publish
    console.log('🚀 执行发布...');
    try {
        const published = await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('#done-button, [test-id="done-button"]')) as HTMLElement[];
            const visibleBtn = btns.find(b => b.offsetParent !== null && !b.hasAttribute('disabled'));
            if (visibleBtn) {
                visibleBtn.click();
                return true;
            }
            return false;
        });

        if (published) {
            console.log('✅ 发布指令已发出！');
        } else {
            // Fallback play
            await page.click('#done-button', { timeout: 5000 });
            console.log('✅ 发布指令已发出 (Fallback)！');
        }
    } catch (e: any) {
        console.warn(`⚠️ 发布异常: ${e.message}`);
    }

    // Wait for the dialog transition
    await page.waitForTimeout(3000);

    // ============================================================
    // 🛡️ 处理 "We're still checking your content" 警告弹窗
    // ============================================================
    // Check for "We're still checking your content" dialog and click "Publish anyway"
    console.log('🔍 检测是否存在内容检查警告弹窗...');
    try {
        let warningBypassed = false;
        let pWaitCount = 0;

        while (!warningBypassed && pWaitCount < 15) { // Poll for up to 15 seconds
            try {
                // Use Playwright's native click with text selector - this penetrates Shadow DOM!
                const publishAnywayBtn = await page.$(':text("Publish anyway")');
                if (publishAnywayBtn) {
                    await publishAnywayBtn.click();
                    console.log('🤖 已自动点击 [Publish anyway] 绕过检查警告！');
                    warningBypassed = true;
                    await page.waitForTimeout(3000);
                    break;
                }
            } catch { /* not found yet */ }

            await page.waitForTimeout(1000);
            pWaitCount++;
        }

        if (!warningBypassed) {
            console.log('✅ 未检测到检查警告弹窗，正常发布。');
        }
    } catch (e: any) {
        console.warn(`⚠️ 警告弹窗处理异常: ${e.message}`);
    }

    // Wait for final success dialog
    await page.waitForTimeout(5000);

    // Try to close the share dialog
    try {
        await page.click('ytcp-button#close-button', { timeout: 5000 });
    } catch { /* no dialog */ }

    // ============================================================
    // 🛡️ 终极自愈循环: 验证是否真 Public，如果是 Draft 则强行夺权
    // ============================================================
    console.log('\n🔍 [强制校验] 正在前往控制台验证视频最终状态...');
    try {
        const contentUrl = channelId
            ? `https://studio.youtube.com/channel/${channelId}/videos/upload`
            : 'https://studio.youtube.com/video';
        await page.goto(contentUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(5000); // Wait for video list to load

        // Verify state and fix if necessary
        let isPublic = false;
        let attempt = 0;

        while (!isPublic && attempt < 3) {
            console.log(`📡 状态审查 (第 ${attempt + 1} 次)...`);

            const scanResult = await page.evaluate((targetTitle) => {
                const rows = Array.from(document.querySelectorAll('ytcp-video-row'));
                // Find the row matching our video
                const row = rows.find(r => r.textContent?.includes(targetTitle));

                if (row) {
                    const text = row.textContent || '';
                    if (text.includes('Public') || text.includes('公开')) {
                        return { found: true, status: 'public' };
                    } else if (text.includes('Draft') || text.includes('草稿')) {
                        // Click "Edit draft" button to fix it
                        const editBtn = row.querySelector('ytcp-button[aria-label*="Edit draft"], ytcp-button[aria-label*="编辑草稿"]') ||
                            row.querySelector('a#edit-draft-button');
                        if (editBtn) {
                            (editBtn as HTMLElement).click();
                            return { found: true, status: 'draft_fixing' };
                        }
                        return { found: true, status: 'draft_locked' };
                    }
                    return { found: true, status: 'unknown', text: text.substring(0, 50) };
                }
                return { found: false };
            }, TITLE.substring(0, 20)); // Match first 20 chars of title

            if (scanResult.found) {
                if (scanResult.status === 'public') {
                    console.log('✅ 绝壁验证通过：视频已成功转为 Public！');
                    isPublic = true;
                    break;
                } else if (scanResult.status === 'draft_fixing') {
                    console.log('⚠️ 发现狗娘养的 Draft 诈尸！正在强行重新执行发布流程...');
                    await page.waitForTimeout(5000);

                    // Recover: Click Next until Visibility tab
                    for (let i = 1; i <= 3; i++) {
                        await page.evaluate(() => {
                            const btns = Array.from(document.querySelectorAll('#next-button'));
                            const visibleBtn = btns.find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled'));
                            if (visibleBtn) (visibleBtn as HTMLElement).click();
                        });
                        await page.waitForTimeout(1000);
                    }

                    // Recover: Force Public
                    await page.evaluate(() => {
                        const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement;
                        if (radio) {
                            radio.scrollIntoView();
                            radio.click();
                        }
                    });
                    await page.waitForTimeout(1000);

                    // Recover: Force Publish
                    await page.evaluate(() => {
                        const btns = Array.from(document.querySelectorAll('#done-button'));
                        const visibleBtn = btns.find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled'));
                        if (visibleBtn) (visibleBtn as HTMLElement).click();
                    });
                    console.log('🤖 强杀完毕！等待弹窗...');
                    await page.waitForTimeout(4000);

                    // Go back to content list to verify again
                    await page.goto(contentUrl, { waitUntil: 'domcontentloaded' });
                    await page.waitForTimeout(4000);
                } else {
                    console.log(`⚠️ 视频状态异常: ${scanResult.status}`);
                    await page.waitForTimeout(5000); // Check again later
                }
            } else {
                console.log('⚠️ 列表中未找到目标视频，等待 5 秒重试...');
                await page.waitForTimeout(5000);
            }

            attempt++;
        }

        if (!isPublic) {
            console.log('❌ 强行转正失败，视频目前仍处于挂起/错误状态。');
            const draftPath = `upload_error_draft_${Date.now()}.png`;
            await page.screenshot({ path: draftPath, fullPage: true });
        }

    } catch (e: any) {
        console.warn(`⚠️ 验证流程异常: ${e.message}`);
    }

    // Screenshot
    const screenshotPath = path.join(process.cwd(), `upload_result_${Date.now()}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log(`📸 最终结果截图: ${screenshotPath}`);

    console.log('\n========================================');
    console.log('🎉 上传流程完成！');
    console.log(`📺 频道: Karen vs AI`);
    console.log(`🎬 标题: ${TITLE}`);
    if (videoUrl) console.log(`🔗 URL: ${videoUrl}`);
    console.log('========================================');

    // Keep browser open for 15 seconds
    console.log('\n⏳ 浏览器 15 秒后关闭...');
    await page.waitForTimeout(15000);
    await context.close();
}

main().catch(err => {
    console.error('Fatal Error:', err.message);
    process.exit(1);
});
