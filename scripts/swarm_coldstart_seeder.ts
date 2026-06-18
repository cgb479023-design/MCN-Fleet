import { chromium, type BrowserContext, type Page } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 👥 Swarm 算法冷启动种子矩阵 (Phase 3)
 * 
 * 功能：
 * 1. 自动利用本地完全隔离的 2 个木偶 Chrome 物理 Profile（不包含主上传号 KAREN_AI，绝对防风控）
 * 2. 注入 Clash 代理 IP 路由，模拟不同物理节点浏览
 * 3. 拟人访问目标视频链接，自动激活播放
 * 4. 模拟高真实度人类互动：
 *    - 💎 拟人点赞 (Like) (70% 概率)
 *    - 💎 订阅频道 (Subscribe) (30% 概率)
 *    - 💎 高拟人慢速打字发弹幕/评论 (Comment) (100% 概率，打字速度 50ms-120ms/字，绝对绕过机器检测)
 * 5. 拟人观看 60s - 120s 贡献首批优质种子留存率，引爆 YouTube 自然流量推荐算法！
 * 
 * 用法：
 *   npx tsx scripts/swarm_coldstart_seeder.ts [videoUrl] [--headed]
 */

interface PuppetConfig {
    name: string;
    profileDir: string;
}

const PUPPETS: PuppetConfig[] = [
    { name: 'AskStudio', profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_AskStudio') },
    { name: 'Geminigen', profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN') }
];

const VIRAL_COMMENTS = [
    "AI self-checkout registers are undefeated! Karen had no chance 💀",
    "I'm 100% on the robot's side. People are so rude to service workers, even automated ones!",
    "This is absolute gold. 'Your coupon is invalid' is the new trigger word 😂",
    "Is it just me or is the camera quality surprisingly good? Excellent CCTV footage!",
    "The voice assistant's flat tone makes the shopper's rage ten times funnier!",
    "This is a masterpiece of AI revenge! Subscribed for more!"
];

async function getPlaywrightProxy(): Promise<{ server: string } | undefined> {
    const clashConfigPath = path.join(process.cwd(), 'config', 'clash.json');
    if (fs.existsSync(clashConfigPath)) {
        try {
            const cfg = JSON.parse(fs.readFileSync(clashConfigPath, 'utf-8'));
            const port = cfg.mixedPort || 7890;
            return { server: `http://127.0.0.1:${port}` };
        } catch {}
    }
    return { server: 'http://127.0.0.1:7897' };
}

// 模拟人类键盘敲击打字序列
async function typeLikeHuman(page: Page, selector: string, text: string) {
    await page.focus(selector);
    for (const char of text) {
        await page.keyboard.type(char);
        const delay = 50 + Math.random() * 70; // 50ms - 120ms 随机延迟模拟物理按键
        await page.waitForTimeout(delay);
    }
}

async function playVideoIfPaused(page: Page): Promise<boolean> {
    try {
        const state = await page.evaluate(() => {
            const video = document.querySelector('video') as HTMLVideoElement;
            if (!video) return 'no_video';
            if (video.paused || video.ended) {
                const playBtn = document.querySelector('.ytp-play-button') as HTMLElement;
                if (playBtn) {
                    playBtn.click();
                    return 'clicked_play_button';
                }
                video.play().catch(() => {});
                return 'called_video_play';
            }
            return 'already_playing';
        });
        console.log(`    🔊 Player State: ${state}`);
        return state !== 'no_video';
    } catch {
        return false;
    }
}

async function clickFirstVisible(page: Page, selectors: string[]): Promise<boolean> {
    for (const sel of selectors) {
        try {
            const btn = await page.$(sel);
            if (btn && await btn.isVisible()) {
                await btn.click();
                return true;
            }
        } catch {}
    }
    return false;
}

async function executeSeedingActions(page: Page, puppetName: string, previousCommentText: string | null = null): Promise<string | null> {
    let topLevelCommentPosted: string | null = null;
    try {
        // 1. 点赞互动 (70% 概率)
        if (Math.random() < 0.70) {
            console.log('  👍 Attempting to Like the video...');
            // 🚨 极其鲁棒的多样式选择器重试阵列，支持新老版 YouTube UI 布局
            const likeSelectors = [
                'ytd-segmented-like-dislike-button-renderer button[aria-pressed="false"]',
                'ytd-segmented-like-dislike-button-renderer button[aria-label*="like" i]',
                'button[aria-label*="like this video" i]',
                'button[title*="like this video" i]',
                'ytd-like-button-renderer button',
                'button[aria-label*="赞" i]'
            ];
            
            // 延长等待点赞组件渲染（支持慢速代理）
            try {
                await page.waitForSelector('ytd-segmented-like-dislike-button-renderer, ytd-like-button-renderer', { timeout: 15000 });
            } catch {}

            const liked = await clickFirstVisible(page, likeSelectors);
            if (liked) {
                console.log('    ✅ Successfully Liked the video!');
            } else {
                console.log('    ℹ️ Like button not found or already pressed, skipping.');
            }
            await page.waitForTimeout(2000 + Math.random() * 2000);
        }

        // 2. 订阅互动 (30% 概率)
        if (Math.random() < 0.30) {
            console.log('  🔔 Attempting to Subscribe...');
            const subSelectors = [
                'ytd-subscribe-button-renderer button',
                'button[aria-label*="Subscribe" i]',
                'button[aria-label*="订阅" i]',
                'yt-button-shape button[aria-label*="Subscribe" i]'
            ];
            
            let subBtn = null;
            for (const sel of subSelectors) {
                const el = await page.$(sel);
                if (el && await el.isVisible()) {
                    subBtn = el;
                    break;
                }
            }

            if (subBtn) {
                const isSubscribed = await page.evaluate((btn) => {
                    return btn.textContent?.includes('Subscribed') || btn.textContent?.includes('已订阅') || btn.ariaLabel?.includes('Unsubscribe') || btn.ariaLabel?.includes('取消订阅');
                }, subBtn);
                
                if (!isSubscribed) {
                    await subBtn.click();
                    console.log('    ✅ Successfully Subscribed to the channel!');
                } else {
                    console.log('    ℹ️ Already subscribed, skipping.');
                }
            } else {
                console.log('    ℹ️ Subscribe button not found, skipping.');
            }
            await page.waitForTimeout(2000 + Math.random() * 2000);
        }

        // 3. 拟人高保真发表热门评论 (100% 概率)
        console.log('  💬 Executing High-Fidelity Comment Injection...');
        // 微微向下滑动以触发 YouTube 评论模块懒加载
        await page.evaluate(() => {
            window.scrollBy({ top: 600, behavior: 'smooth' });
        });
        await page.waitForTimeout(5000);

        // 等待评论区主要元素渲染
        const simpleBoxSelectors = [
            'ytd-comment-simplebox-renderer',
            'ytd-comments-header-renderer',
            '#placeholder-area',
            'yt-formatted-string#simplebox-placeholder'
        ];
        
        let boxFound = false;
        for (const sel of simpleBoxSelectors) {
            try {
                await page.waitForSelector(sel, { timeout: 8000 });
                boxFound = true;
                break;
            } catch {}
        }
        
        if (!boxFound) {
            throw new Error('Comments area did not load in time.');
        }

        // 如果存在前置木偶评论，启动 P2P 回复逻辑
        let replySuccess = false;
        if (previousCommentText) {
            console.log(`  🔗 P2P Coordination Mode: Searching for parent comment: "${previousCommentText.substring(0, 45)}..."`);
            try {
                const threads = await page.$$('ytd-comment-thread-renderer');
                for (const thread of threads) {
                    const contentEl = await thread.$('#content-text');
                    if (contentEl) {
                        const text = await contentEl.innerText();
                        if (text && text.toLowerCase().includes(previousCommentText.toLowerCase().substring(0, 20))) {
                            console.log(`    🎯 Parent comment located! Initiating reply thread.`);
                            
                            // 查找并点击回复按钮
                            const replyBtnSelectors = [
                                '#reply-button-end button',
                                'ytd-button-shape button[aria-label*="Reply" i]',
                                'button[aria-label*="Reply" i]',
                                'button[aria-label*="回复" i]',
                                'ytd-button-shape button'
                            ];
                            
                            let replyBtn = null;
                            for (const sel of replyBtnSelectors) {
                                const btn = await thread.$(sel);
                                if (btn && await btn.isVisible()) {
                                    replyBtn = btn;
                                    break;
                                }
                            }
                            
                            if (replyBtn) {
                                await replyBtn.click();
                                await page.waitForTimeout(3000);
                                
                                // 定位回复输入文本框
                                const replyTextarea = await thread.$('ytd-commentbox #contenteditable-root, div[contenteditable="true"], textarea');
                                if (replyTextarea) {
                                    const viralReplies = [
                                        "Honestly, this is so true. The machine was just doing its job!",
                                        "Exactly! I can't believe how some people lose their minds over self-checkout.",
                                        "Haha right? 'Your coupon is invalid' is the perfect robot line 😂",
                                        "Agreed, it's like people forgot how to behave in public. The CCTV doesn't lie!",
                                        "Absolutely. Serves her right, automated karma is the best karma!"
                                    ];
                                    const replyText = viralReplies[Math.floor(Math.random() * viralReplies.length)];
                                    console.log(`    ⌨️ Typing P2P Reply: "${replyText}"`);
                                    
                                    await replyTextarea.focus();
                                    for (const char of replyText) {
                                        await page.keyboard.type(char);
                                        await page.waitForTimeout(50 + Math.random() * 60);
                                    }
                                    await page.waitForTimeout(2000);
                                    
                                    const submitBtnSelectors = [
                                        'ytd-commentbox #submit-button button',
                                        '#submit-button button',
                                        'button[aria-label*="Reply" i]',
                                        'button[aria-label*="回复" i]'
                                    ];
                                    
                                    let submitBtn = null;
                                    for (const sel of submitBtnSelectors) {
                                        const btn = await thread.$(sel);
                                        if (btn && await btn.isVisible()) {
                                            submitBtn = btn;
                                            break;
                                        }
                                    }
                                    
                                    if (submitBtn) {
                                        await submitBtn.click();
                                        console.log(`    ✅ P2P Reply comment published successfully by ${puppetName}!`);
                                        replySuccess = true;
                                        await page.waitForTimeout(2000);
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (e: any) {
                console.log(`    ⚠️ P2P Reply coordination failed: ${e.message}`);
            }
        }

        // 如果没有找到前置评论，或者回复失败，则优雅自愈，发表全新的顶级评论
        if (!replySuccess) {
            if (previousCommentText) {
                console.log('    ℹ️ Parent comment was not indexed yet. Self-healing to publish a new top-level comment.');
            }
            // 点击占位输入区以展开真正的评论文本域
            const commentPlaceholderSelectors = [
                'yt-formatted-string#simplebox-placeholder',
                '#placeholder-area',
                'ytd-comment-simplebox-renderer #placeholder-area',
                'div#placeholder-area'
            ];
            const placeholderClicked = await clickFirstVisible(page, commentPlaceholderSelectors);
            if (placeholderClicked) {
                await page.waitForTimeout(2000);
            }

            // 定位真正的打字文本框
            const activeTextareaSelectors = [
                'ytd-commentbox #contenteditable-root',
                '#contenteditable-root',
                'div[contenteditable="true"]',
                '#contenteditable-textarea'
            ];
            
            let activeSel = '';
            for (const sel of activeTextareaSelectors) {
                const el = await page.$(sel);
                if (el && await el.isVisible()) {
                    activeSel = sel;
                    break;
                }
            }
            
            if (!activeSel) {
                throw new Error('Comment editable textarea not found.');
            }

            // 随机挑选一句具有争议火药味的爆款评论
            const commentText = VIRAL_COMMENTS[Math.floor(Math.random() * VIRAL_COMMENTS.length)];
            console.log(`    ⌨️ Typing Top-Level: "${commentText}"`);
            
            // 像人类一样敲击键盘打字
            await typeLikeHuman(page, activeSel, commentText);
            await page.waitForTimeout(2000);

            // 点击提交评论按钮
            const submitBtnSelectors = [
                'ytd-commentbox #submit-button button',
                '#submit-button button',
                'button[aria-label*="Comment" i]',
                'button[aria-label*="评论" i]'
            ];
            const commented = await clickFirstVisible(page, submitBtnSelectors);
            if (commented) {
                console.log(`    ✅ Top-level comment published successfully by puppet: ${puppetName}!`);
                topLevelCommentPosted = commentText;
            } else {
                console.error('    ❌ Submit button not found!');
            }
        }

    } catch (e: any) {
        console.warn(`    ⚠️ Seeding interaction failed: ${e.message}`);
    }
    return topLevelCommentPosted;
}

async function runSeederForPuppet(puppet: PuppetConfig, url: string, headless: boolean, previousCommentText: string | null = null): Promise<string | null> {
    console.log('\n============================================================');
    console.log(`👥 [Seeding] Puppet: ${puppet.name} starting...`);
    console.log(`📁 Profile: ${puppet.profileDir}`);
    
    if (!fs.existsSync(puppet.profileDir)) {
        console.log('  ⚠️ Profile directory not found, skipping.');
        return null;
    }

    const proxy = await getPlaywrightProxy();
    console.log(`🌐 Proxy Routing: ${proxy ? proxy.server : 'Direct'}`);

    const context = await chromium.launchPersistentContext(puppet.profileDir, {
        headless,
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--mute-audio'
        ],
        proxy
    });

    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    
    let postedComment: string | null = null;
    try {
        console.log(`🎯 Accessing video page: ${url}`);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(5000);

        // 清理初始提示弹窗
        await page.evaluate(() => {
            const dismissSelectors = [
                'tp-yt-paper-button[aria-label*="dismiss" i]',
                'button[aria-label*="Accept all" i]',
                'button[aria-label*="同意" i]',
                '.ytp-ad-overlay-close-button'
            ];
            for (const sel of dismissSelectors) {
                (document.querySelector(sel) as HTMLElement)?.click();
            }
        });

        // 强行开播
        await playVideoIfPaused(page);
        await page.waitForTimeout(2000);

        // 核心冷启动种子操作（点赞/订阅/评论）
        postedComment = await executeSeedingActions(page, puppet.name, previousCommentText);

        // 拟人观看 60 到 90 秒，贡献高保留率
        const watchSec = Math.round(60 + Math.random() * 30);
        console.log(`⏳ Watching video to seed high-retention AVD for ${watchSec}s...`);
        
        const start = Date.now();
        while (Date.now() - start < watchSec * 1000) {
            // 每隔 15 秒模拟鼠标微动与微小滑动，维持高保真活跃度
            await page.waitForTimeout(15000);
            try {
                const x = 200 + Math.random() * 300;
                const y = 300 + Math.random() * 300;
                await page.mouse.move(x, y, { steps: 5 });
                
                await page.evaluate(() => {
                    window.scrollBy({ top: (Math.random() > 0.5 ? 10 : -10), behavior: 'smooth' });
                });
            } catch {}
            process.stdout.write(`\r    ⏱️ Simulated Playback: ${Math.round((Date.now() - start) / 1000)}s / ${watchSec}s`);
        }
        console.log('\n    ✅ Completed organic play seeding!');
    } catch (e: any) {
        console.error(`❌ Execution error: ${e.message}`);
    } finally {
        await context.close();
    }
    
    return postedComment;
}

async function main() {
    const rawArgs = process.argv.slice(2);
    const headed = rawArgs.includes('--headed');
    const url = rawArgs.find(arg => arg.startsWith('http')) || 'https://youtu.be/m9en3BmfynM';

    console.log('🤖 MCN Fleet Swarm Seeding Matrix v1.0 online');
    console.log(`📺 Seeding Target: ${url}`);
    console.log(`🛠️ Mode: ${headed ? 'Headed (Visualized)' : 'Headless (Silent)'}`);
    
    let lastPostedComment: string | null = null;
    for (let i = 0; i < PUPPETS.length; i++) {
        const puppet = PUPPETS[i];
        
        // 防关联风控冷却
        if (i > 0) {
            const coolSec = Math.round(15 + Math.random() * 15);
            console.log(`⏳ Cool-down pause between accounts: ${coolSec}s...`);
            await new Promise(resolve => setTimeout(resolve, coolSec * 1000));
        }
        
        const comment = await runSeederForPuppet(puppet, url, !headed, lastPostedComment);
        if (comment) {
            lastPostedComment = comment;
        }
    }
    
    console.log('\n============================================================');
    console.log('🎉 Swarm Cold-Start Seeding round completed successfully!');
    console.log('============================================================');
}

main().catch(err => {
    console.error('Fatal Error:', err);
    process.exit(1);
});
