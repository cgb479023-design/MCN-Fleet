/**
 * MatrixUploader v7 - 使用 Playwright Chromium（更稳定）
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verify() {
  console.log('🚀 MatrixUploader v7 - Playwright Chromium 验证\n');
  
  const results: any[] = [];
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : '⚠️';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg });
  }
  
  try {
    // 1. 加载 cookies
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    console.log(`📦 加载 ${cookies.length} 个 cookies\n`);
    
    // 2. 使用 Playwright 自带的 Chromium（更稳定）
    console.log('🌐 启动 Playwright Chromium...');
    const browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox']
    });
    log('PASS', 'Chromium 启动成功');
    
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: cookies[0]?.userAgent || 'Mozilla/5.0',
      locale: 'zh-CN'
    });
    
    await context.addCookies(cookies);
    log('PASS', 'Cookies 注入成功');
    
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    
    // 3. 访问 YouTube
    console.log('\n📺 访问 YouTube Studio...');
    await page.goto('https://studio.youtube.com/', { 
      waitUntil: 'domcontentloaded',
      timeout: 15000 
    });
    await page.waitForTimeout(3000);
    
    // 处理兼容性警告
    try {
      await page.evaluate(() => {
        const skip = Array.from(document.querySelectorAll('a, button, span, div'))
          .find((el: any) => el.textContent?.includes('SKIP TO YOUTUBE STUDIO'));
        if (skip) (skip as HTMLElement).click();
      });
      await page.waitForTimeout(1000);
    } catch {}
    
    const url = page.url();
    const isLoggedIn = url.includes('youtube.com') && !url.includes('login');
    log(isLoggedIn ? 'PASS' : 'WARN', `YouTube 访问: ${url.substring(0, 50)}...`);
    
    // 4. 截图
    await page.screenshot({ path: 'g:\\MCN Fleet\\matrix_v7_studio.png' });
    console.log('📸 截图: matrix_v7_studio.png');
    
    // 5. 提取频道 ID
    const channelId = await page.evaluate(() => {
      const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    });
    
    if (channelId) {
      log('PASS', `频道 ID: ${channelId}`);
      
      // 6. 导航到上传页面
      console.log('\n📤 访问上传页面...');
      await page.goto(
        `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`,
        { waitUntil: 'domcontentloaded' }
      );
      await page.waitForTimeout(4000);
      
      // 处理兼容性警告
      try {
        await page.evaluate(() => {
          const skip = Array.from(document.querySelectorAll('a, button, span, div'))
            .find((el: any) => el.textContent?.includes('SKIP TO YOUTUBE STUDIO'));
          if (skip) (skip as HTMLElement).click();
        });
        await page.waitForTimeout(1000);
      } catch {}
      
      log('PASS', '上传页面导航成功');
      
      // 7. 检查页面内容
      const content = await page.evaluate(() => ({
        url: window.location.href,
        hasUpload: document.body.textContent?.includes('Upload') || false,
        fileInputs: document.querySelectorAll('input[type="file"]').length
      }));
      
      console.log(`   URL: ${content.url.substring(0, 60)}`);
      console.log(`   包含 Upload: ${content.hasUpload}`);
      console.log(`   文件输入框: ${content.fileInputs}`);
      
      log(content.hasUpload ? 'PASS' : 'WARN', '上传页面内容检测');
      
      // 8. 截图
      await page.screenshot({ path: 'g:\\MCN Fleet\\matrix_v7_upload.png' });
      console.log('📸 截图: matrix_v7_upload.png');
      
    } else {
      log('WARN', '未提取到频道 ID');
    }
    
    // 报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v7 验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    console.log(`\n✅ 通过: ${passCount}/${results.length}`);
    
    if (passCount >= 4) {
      console.log('\n🎉 核心功能验证通过！');
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V7_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      results,
      summary: { pass: passCount, total: results.length }
    }, null, 2));
    
    console.log('\n📄 报告: graphify-out/MATRIX_V7_RESULT.json');
    
    console.log('\n⏳ 10 秒后关闭浏览器...');
    await new Promise(r => setTimeout(r, 10000));
    await browser.close();
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
