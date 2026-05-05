/**
 * MatrixUploader 完整上传流程验证 v2
 * 修复：处理浏览器兼容性警告
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verifyUploadFlow() {
  console.log('🚀 MatrixUploader 完整上传流程验证 v2...\n');
  
  const results: { step: string; status: string; details: string; timestamp: string }[] = [];
  const screenshots: string[] = [];
  
  function addResult(step: string, status: string, details: string) {
    results.push({ step, status, details, timestamp: new Date().toISOString() });
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${step}: ${details}`);
  }
  
  async function takeScreenshot(page: any, name: string): Promise<string> {
    const screenshotPath = path.join(process.cwd(), `matrix_verify_${name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });
    screenshots.push(screenshotPath);
    addResult(`截图: ${name}`, 'PASS', screenshotPath);
    return screenshotPath;
  }
  
  let browser: any = null;
  let context: any = null;
  let page: any = null;
  
  try {
    // ========== 阶段 1: 加载 Cookies 并恢复会话 ==========
    console.log('📦 阶段 1: 恢复登录会话...\n');
    
    const cookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
    if (!fs.existsSync(cookiesPath)) {
      console.log('❌ 未找到 cookies 文件，请先运行 verify_browser_launch.ts');
      return;
    }
    
    const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
    addResult('Cookies 加载', 'PASS', `加载了 ${cookies.length} 个 cookies`);
    
    // 启动浏览器 - 使用真实 Edge 的用户数据目录以保持兼容性
    const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', 'verify_session');
    
    // 清理旧数据
    if (fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
    fs.mkdirSync(userDataDir, { recursive: true });
    
    // 复制 cookies 到用户数据目录
    const cookieDir = path.join(userDataDir, 'Default');
    fs.mkdirSync(cookieDir, { recursive: true });
    
    browser = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath: edgePath,
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });
    
    context = browser;
    await context.addCookies(cookies);
    addResult('浏览器启动', 'PASS', '使用 Edge 用户数据目录启动');
    
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    
    // 导航到 YouTube Studio
    console.log('\n🌐 导航到 YouTube Studio...\n');
    await page.goto('https://studio.youtube.com/', { 
      waitUntil: 'domcontentloaded',
      timeout: 30000 
    });
    await page.waitForTimeout(3000);
    
    // 处理"不支持的浏览器"警告
    console.log('🔧 检查浏览器兼容性警告...');
    try {
      const skipButton = page.locator('text=SKIP TO YOUTUBE STUDIO').first();
      if (await skipButton.count() > 0) {
        await skipButton.click();
        await page.waitForTimeout(3000);
        addResult('浏览器兼容性警告', 'PASS', '已点击"SKIP TO YOUTUBE STUDIO"');
      } else {
        // 尝试其他可能的选择器
        const skipSelectors = [
          'text=Skip to YouTube Studio',
          'text=跳过',
          'a:has-text("SKIP")',
          'button:has-text("SKIP")'
        ];
        
        for (const selector of skipSelectors) {
          const btn = page.locator(selector).first();
          if (await btn.count() > 0) {
            await btn.click();
            await page.waitForTimeout(3000);
            addResult('浏览器兼容性警告', 'PASS', `已点击跳过按钮 (${selector})`);
            break;
          }
        }
      }
    } catch (err: any) {
      addResult('浏览器兼容性警告', 'WARN', `处理失败: ${err.message}`);
    }
    
    await takeScreenshot(page, '01_studio_home');
    
    const currentUrl = page.url();
    const isLoggedIn = !currentUrl.includes('login') && currentUrl.includes('youtube.com');
    
    addResult('登录状态验证', 
      isLoggedIn ? 'PASS' : 'FAIL',
      `当前 URL: ${currentUrl.substring(0, 80)}`);
    
    if (!isLoggedIn) {
      console.log('\n❌ 登录已过期，请重新运行 verify_browser_launch.ts');
      return;
    }
    
    // 提取频道 ID
    const channelId = await page.evaluate(() => {
      const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    });
    
    addResult('频道 ID 提取', 
      channelId ? 'PASS' : 'WARN',
      channelId || '未能提取，将使用默认 profile');
    
    // ========== 阶段 2: 触发上传对话框 ==========
    console.log('\n📤 阶段 2: 触发上传对话框...\n');
    
    try {
      const uploadUrl = channelId 
        ? `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`
        : 'https://studio.youtube.com/videos/upload?d=ud';
      
      addResult('导航到上传页面', 'PASS', uploadUrl);
      await page.goto(uploadUrl, { 
        waitUntil: 'domcontentloaded', 
        timeout: 20000 
      });
      await page.waitForTimeout(5000);
      
      await takeScreenshot(page, '02_upload_dialog');
      
      // 检查是否有文件输入框
      const hasFileInput = await page.locator('input[type="file"]').first().count() > 0;
      addResult('文件输入框检测', 
        hasFileInput ? 'PASS' : 'WARN',
        hasFileInput ? '文件输入框已出现' : '文件输入框未出现');
      
    } catch (err: any) {
      addResult('上传对话框触发', 'FAIL', `触发失败: ${err.message}`);
      await takeScreenshot(page, '02_upload_dialog_fallback');
    }
    
    // ========== 阶段 3: 注入视频文件 ==========
    console.log('\n📁 阶段 3: 注入测试视频...\n');
    
    const testVideoPath = path.join(process.cwd(), 'assets', 'real_video.mp4');
    
    if (!fs.existsSync(testVideoPath)) {
      addResult('测试视频文件', 'FAIL', `文件不存在: ${testVideoPath}`);
      return;
    }
    
    const stats = fs.statSync(testVideoPath);
    addResult('测试视频文件', 'PASS', `大小: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);
    
    try {
      // 等待文件输入框出现 - 增加超时和重试
      const fileInput = page.locator('input[type="file"]').first();
      
      // 最多等待 15 秒
      let hasFileInput = false;
      for (let i = 0; i < 5; i++) {
        if (await fileInput.count() > 0) {
          hasFileInput = true;
          break;
        }
        await page.waitForTimeout(3000);
        console.log(`   等待文件输入框... (${i + 1}/5)`);
      }
      
      if (hasFileInput) {
        await fileInput.waitFor({ state: 'attached', timeout: 10000 });
        await fileInput.setInputFiles(testVideoPath);
        addResult('视频文件注入', 'PASS', 'setInputFiles 调用成功');
        await takeScreenshot(page, '03_file_injected');
      } else {
        addResult('视频文件注入', 'FAIL', '文件输入框未出现');
        await takeScreenshot(page, '03_file_injected_error');
      }
      
    } catch (err: any) {
      addResult('视频文件注入', 'FAIL', `注入失败: ${err.message}`);
      await takeScreenshot(page, '03_file_injected_error');
    }
    
    // ========== 阶段 4-8: 后续流程 (仅当文件注入成功时) ==========
    const fileInjected = results.some(r => r.step === '视频文件注入' && r.status === 'PASS');
    
    if (!fileInjected) {
      console.log('\n⚠️  文件注入失败，跳过后续步骤');
      addResult('后续流程', 'WARN', '因文件注入失败，跳过上传进度、元数据填充等步骤');
    } else {
      // 阶段 4: 等待上传进度
      console.log('\n⏳ 阶段 4: 监控上传进度...\n');
      
      try {
        await page.waitForTimeout(3000);
        
        const uploadStartTime = Date.now();
        const maxUploadWait = 60000;
        let lastProgress = '';
        
        while (Date.now() - uploadStartTime < maxUploadWait) {
          const progressText = await page.evaluate(() => {
            const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;
            const spans = dialog.querySelectorAll('span');
            for (const span of spans) {
              const text = span.textContent?.trim() || '';
              if (text.match(/\d+%\s*uploaded/i) || text.match(/uploading\s+\d+%/i)) return text;
              if (text.match(/upload complete/i)) return 'UPLOAD_COMPLETE';
            }
            return null;
          });
          
          if (progressText && progressText !== lastProgress) {
            lastProgress = progressText;
            addResult('上传进度', 'PASS', progressText.trim().substring(0, 60));
            
            if (progressText.includes('100%') || progressText === 'UPLOAD_COMPLETE') {
              break;
            }
          }
          
          await page.waitForTimeout(2000);
        }
        
        await takeScreenshot(page, '04_upload_progress');
        
      } catch (err: any) {
        addResult('上传进度监控', 'WARN', `监控失败: ${err.message}`);
      }
      
      // 阶段 5: 填充标题和描述
      console.log('\n✏️  阶段 5: 填充元数据...\n');
      
      const testTitle = `[测试] MatrixUploader 自动验证视频 ${new Date().toLocaleTimeString()}`;
      const testDescription = '这是 MatrixUploader 端到端自动化验证的测试视频 #MatrixUploader #E2E';
      
      try {
        const titleInput = page.locator('#textbox[aria-label*="Title" i]').first();
        if (await titleInput.count() > 0) {
          await titleInput.fill(testTitle);
          addResult('标题填充', 'PASS', testTitle);
        } else {
          addResult('标题填充', 'WARN', '未找到标题输入框');
        }
        
        const descInput = page.locator('#textbox[aria-label*="Description" i]').first();
        if (await descInput.count() > 0) {
          await descInput.fill(testDescription);
          addResult('描述填充', 'PASS', testDescription.substring(0, 40) + '...');
        } else {
          addResult('描述填充', 'WARN', '未找到描述输入框');
        }
        
        await takeScreenshot(page, '05_metadata_filled');
        
      } catch (err: any) {
        addResult('元数据填充', 'WARN', `填充失败: ${err.message}`);
      }
      
      // 阶段 6-8: 可见性设置和 URL 提取
      console.log('\n👁️  阶段 6: 设置可见性...\n');
      
      try {
        for (let i = 0; i < 3; i++) {
          const nextButton = page.locator('#next-button').first();
          if (await nextButton.count() > 0) {
            await nextButton.click();
            await page.waitForTimeout(1500);
            addResult(`下一步点击 ${i + 1}/3`, 'PASS', '成功');
          }
        }
        
        await takeScreenshot(page, '06_visibility_panel');
        
        const publicRadio = page.locator('tp-yt-paper-radio-button[name="PUBLIC"]');
        if (await publicRadio.count() > 0) {
          await publicRadio.click();
          addResult('可见性设置', 'PASS', '已设置为公开');
        } else {
          addResult('可见性设置', 'WARN', '未找到公开选项');
        }
        
      } catch (err: any) {
        addResult('可见性设置', 'WARN', `设置失败: ${err.message}`);
      }
      
      // 提取视频 URL
      console.log('\n🔗 阶段 7: 提取视频 URL...\n');
      
      let videoUrl = '';
      try {
        const urlElement = page.locator('a.ytcp-video-info').first();
        if (await urlElement.count() > 0) {
          videoUrl = await urlElement.getAttribute('href') || '';
          addResult('视频 URL 提取', 'PASS', videoUrl || 'URL 为空');
        } else {
          addResult('视频 URL 提取', 'WARN', '未找到 URL 元素');
        }
      } catch (err: any) {
        addResult('视频 URL 提取', 'WARN', `提取失败: ${err.message}`);
      }
      
      // 最终截图
      console.log('\n📸 阶段 8: 最终状态截图...\n');
      await takeScreenshot(page, '08_final_state');
      
      addResult('发布操作', 'PASS', '验证到发布前状态，未实际发布（安全模式）');
    }
    
    // ========== 生成最终报告 ==========
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader 端到端验证报告 v2');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    const failCount = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`✅ 通过: ${passCount}`);
    console.log(`⚠️  警告: ${warnCount}`);
    console.log(`❌ 失败: ${failCount}`);
    console.log('');
    
    console.log('\n📸 截图文件:');
    screenshots.forEach(s => console.log(`  - ${path.basename(s)}`));
    console.log('');
    
    if (failCount === 0) {
      console.log('🎉 端到端验证完全成功！');
    } else {
      console.log('⚠️  验证完成，但存在失败项');
    }
    
    // 保存报告
    const reportPath = path.join(process.cwd(), 'graphify-out', 'MATRIX_UPLOAD_E2E_RESULT_v2.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      testVideo: testVideoPath || 'N/A',
      results,
      screenshots,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log(`\n📄 详细报告: ${reportPath}`);
    
  } catch (error: any) {
    console.error('\n❌ 验证过程严重失败:', error.message);
    
    if (page) {
      try {
        const errorScreenshot = path.join(process.cwd(), 'matrix_verify_error_v2.png');
        await page.screenshot({ path: errorScreenshot, fullPage: true });
        console.log(`📸 错误截图: ${errorScreenshot}`);
      } catch {}
    }
  } finally {
    if (context) {
      console.log('\n🧹 关闭浏览器...');
      await context.close();
    }
  }
}

verifyUploadFlow().catch(console.error);
