/**
 * MatrixUploader v8 - 自我进化修复版
 * 
 * 关键改进：
 * 1. 更强力的 SKIP 处理 - 多重策略 + 显式等待
 * 2. 添加调试截图确认每一步
 * 3. 频道 ID 提取增强
 * 4. 如果自动失败，立即请求用户手动协助
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verify() {
  console.log('🚀 MatrixUploader v8 - 自我进化修复版\n');
  
  const results: any[] = [];
  let userHelpNeeded = false;
  
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg, time: new Date().toISOString() });
  }
  
  async function screenshot(page: any, name: string) {
    try {
      await page.screenshot({ path: `g:\\MCN Fleet\\matrix_v8_${name}.png` });
      console.log(`   📸 ${name}`);
    } catch {}
  }
  
  try {
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    console.log(`📦 加载 ${cookies.length} 个 cookies\n`);
    
    // 启动 Chromium
    console.log('🌐 启动浏览器...');
    const browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox']
    });
    
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      locale: 'zh-CN'
    });
    
    await context.addCookies(cookies);
    log('PASS', '浏览器启动 + Cookies 注入');
    
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    
    // ========== 步骤 1: 导航到 YouTube Studio ==========
    console.log('\n📺 步骤 1: 导航到 YouTube Studio...');
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    await screenshot(page, '01_after_nav');
    
    // ========== 步骤 2: 处理兼容性警告 ==========
    console.log('\n🔧 步骤 2: 处理兼容性警告...');
    
    // 检查是否在警告页面
    const isWarningPage = await page.evaluate(() => {
      return document.body.textContent?.includes('Improve your experience') || false;
    });
    
    if (isWarningPage) {
      console.log('   检测到兼容性警告页面，开始处理...');
      
      // 策略 1: 查找并点击 "SKIP TO YOUTUBE STUDIO" 链接
      let skipSuccess = false;
      
      // 方法 A: 通过文本查找
      skipSuccess = await page.evaluate(() => {
        const allElements = Array.from(document.querySelectorAll('a, button, span, div, p'));
        const skipElement = allElements.find(el => {
          const text = el.textContent?.trim();
          return text === 'SKIP TO YOUTUBE STUDIO';
        });
        
        if (skipElement) {
          // 滚动到元素并点击
          (skipElement as HTMLElement).scrollIntoView({ behavior: 'smooth' });
          (skipElement as HTMLElement).click();
          return true;
        }
        return false;
      });
      
      if (skipSuccess) {
        console.log('   ✅ 方法 A: 点击 SKIP 链接成功');
        log('PASS', 'SKIP 警告 - 方法 A');
      } else {
        console.log('   ⚠️ 方法 A 失败，尝试方法 B...');
        
        // 方法 B: 直接导航到 Studio
        await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(3000);
        
        const stillWarning = await page.evaluate(() => {
          return document.body.textContent?.includes('Improve your experience') || false;
        });
        
        if (!stillWarning) {
          console.log('   ✅ 方法 B: 重新导航成功');
          log('PASS', 'SKIP 警告 - 方法 B');
        } else {
          console.log('   ⚠️ 方法 B 也失败，尝试方法 C...');
          
          // 方法 C: 使用 page.click 通过角色
          try {
            await page.click('text=SKIP TO YOUTUBE STUDIO', { timeout: 5000 });
            await page.waitForTimeout(3000);
            console.log('   ✅ 方法 C: page.click 成功');
            log('PASS', 'SKIP 警告 - 方法 C');
          } catch {
            console.log('   ❌ 所有自动方法失败');
            log('WARN', 'SKIP 警告 - 自动处理失败');
            userHelpNeeded = true;
          }
        }
      }
      
      await screenshot(page, '02_after_skip');
      
    } else {
      console.log('   ✅ 未检测到警告页面');
      log('PASS', '无警告页面');
    }
    
    // ========== 步骤 3: 提取频道 ID ==========
    console.log('\n🆔 步骤 3: 提取频道 ID...');
    
    // 等待页面完全加载
    await page.waitForTimeout(2000);
    await screenshot(page, '03_studio_home');
    
    const channelId = await page.evaluate(() => {
      // 方法 1: URL 提取
      const urlMatch = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
      if (urlMatch) return urlMatch[1];
      
      // 方法 2: 页面内容提取
      const bodyText = document.body.textContent || '';
      const match = bodyText.match(/UC[a-zA-Z0-9_-]{20,}/);
      return match ? match[0] : null;
    });
    
    if (channelId) {
      console.log(`   ✅ 频道 ID: ${channelId}`);
      log('PASS', `频道 ID: ${channelId}`);
    } else {
      console.log('   ⚠️ 未提取到频道 ID');
      log('WARN', '频道 ID 提取失败');
      userHelpNeeded = true;
    }
    
    // ========== 步骤 4: 导航到上传页面 ==========
    console.log('\n📤 步骤 4: 导航到上传页面...');
    
    if (channelId) {
      await page.goto(
        `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`,
        { waitUntil: 'domcontentloaded' }
      );
    } else {
      await page.goto('https://studio.youtube.com/videos/upload?d=ud', {
        waitUntil: 'domcontentloaded'
      });
    }
    
    await page.waitForTimeout(5000);
    await screenshot(page, '04_upload_page');
    
    // 处理可能的警告
    const isWarningAfterUpload = await page.evaluate(() => {
      return document.body.textContent?.includes('Improve your experience') || false;
    });
    
    if (isWarningAfterUpload) {
      try {
        await page.click('text=SKIP TO YOUTUBE STUDIO', { timeout: 5000 });
        await page.waitForTimeout(3000);
        log('PASS', '上传页面 SKIP 警告处理');
      } catch {
        log('WARN', '上传页面 SKIP 警告处理失败');
      }
      await screenshot(page, '04b_after_skip');
    }
    
    // ========== 步骤 5: 检查上传对话框 ==========
    console.log('\n🔍 步骤 5: 检查上传对话框...');
    
    const pageContent = await page.evaluate(() => {
      return {
        url: window.location.href,
        title: document.title,
        bodyText: document.body.textContent?.substring(0, 500),
        hasUpload: document.body.textContent?.includes('Upload') || false,
        hasSelectFiles: document.body.textContent?.includes('Select files') || false,
        fileInputs: document.querySelectorAll('input[type="file"]').length,
        buttons: Array.from(document.querySelectorAll('button'))
          .map(b => b.textContent?.trim().substring(0, 30))
          .filter(Boolean)
          .slice(0, 10)
      };
    });
    
    console.log(`   URL: ${pageContent.url.substring(0, 70)}`);
    console.log(`   标题: ${pageContent.title}`);
    console.log(`   包含 Upload: ${pageContent.hasUpload}`);
    console.log(`   包含 Select files: ${pageContent.hasSelectFiles}`);
    console.log(`   文件输入框: ${pageContent.fileInputs}`);
    console.log(`   按钮: ${pageContent.buttons.join(' | ')}`);
    
    if (pageContent.hasUpload && pageContent.hasSelectFiles) {
      console.log('   ✅ 上传对话框已显示');
      log('PASS', '上传对话框完整显示');
    } else if (pageContent.hasUpload) {
      console.log('   ⚠️ 上传页面已加载，但未显示上传对话框');
      log('WARN', '上传页面加载但对话框未显示');
      userHelpNeeded = true;
    } else {
      console.log('   ❌ 未检测到上传相关内容');
      log('FAIL', '上传页面异常');
      userHelpNeeded = true;
    }
    
    // ========== 最终报告 ==========
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v8 验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    const failCount = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`\n✅ 通过: ${passCount}`);
    console.log(`⚠️  警告: ${warnCount}`);
    console.log(`❌ 失败: ${failCount}`);
    
    if (userHelpNeeded) {
      console.log('\n⚠️  需要你的手动协助！');
      console.log('请在打开的浏览器中:');
      console.log('  1. 如果看到"Improve your experience"，点击"SKIP TO YOUTUBE STUDIO"');
      console.log('  2. 确认进入了 YouTube Studio 首页');
      console.log('  3. 查看 URL 中的频道 ID (UC...)');
      console.log('  4. 点击右上角 Create → Upload videos');
      console.log('  5. 完成后告诉我"已完成"');
      
      // 等待用户操作
      console.log('\n⏳ 等待你的操作... (60 秒超时)');
      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), 60000);
      });
      
      // 用户操作后再次检查
      console.log('\n🔄 重新检查页面状态...');
      await screenshot(page, '05_after_user_help');
      
      const finalCheck = await page.evaluate(() => ({
        url: window.location.href,
        hasUpload: document.body.textContent?.includes('Upload') || false,
        fileInputs: document.querySelectorAll('input[type="file"]').length
      }));
      
      console.log(`   URL: ${finalCheck.url.substring(0, 70)}`);
      console.log(`   包含 Upload: ${finalCheck.hasUpload}`);
      console.log(`   文件输入框: ${finalCheck.fileInputs}`);
      
      if (finalCheck.fileInputs > 0) {
        log('PASS', '用户协助后 - 上传对话框成功');
      }
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V8_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      results,
      userHelpNeeded,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log('\n📄 报告: graphify-out/MATRIX_V8_RESULT.json');
    
    // 保持浏览器打开
    console.log('\n⏳ 浏览器保持打开...');
    console.log('   如需继续测试，请告诉我');
    console.log('   关闭浏览器窗口即可结束\n');
    
    // 等待用户关闭浏览器
    await new Promise<void>((resolve) => {
      context.on('close', () => resolve());
    });
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
