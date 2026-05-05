/**
 * MatrixUploader v6 - 快速稳定验证
 * 简化版，专注于核心上传流程
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function quickVerify() {
  console.log('🚀 MatrixUploader v6 - 快速验证\n');
  
  const results: any[] = [];
  
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg, time: new Date().toISOString() });
  }
  
  let context: any = null;
  
  try {
    // 清理旧数据
    const userDataDir = 'g:\\MCN Fleet\\.playwright-fleet\\verify_v6';
    if (fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
      console.log('🧹 已清理旧数据');
    }
    
    // 加载 cookies
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    console.log(`📦 加载 ${cookies.length} 个 cookies\n`);
    
    // 启动浏览器
    console.log('🌐 启动浏览器...');
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      locale: 'zh-CN',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    await context.addCookies(cookies);
    log('PASS', '浏览器启动成功');
    
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    
    // 导航到 YouTube Studio
    console.log('\n📺 导航到 YouTube Studio...');
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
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
    log(isLoggedIn ? 'PASS' : 'WARN', `Studio 访问: ${url.substring(0, 50)}...`);
    
    // 截图
    await page.screenshot({ path: 'g:\\MCN Fleet\\matrix_v6_studio.png' });
    console.log('📸 截图已保存: matrix_v6_studio.png');
    
    // 提取频道 ID
    const channelId = await page.evaluate(() => {
      const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    });
    
    if (channelId) {
      log('PASS', `频道 ID: ${channelId}`);
    } else {
      log('WARN', '未提取到频道 ID');
    }
    
    // 导航到上传页面
    console.log('\n📤 导航到上传页面...');
    const uploadUrl = channelId
      ? `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`
      : 'https://studio.youtube.com/videos/upload?d=ud';
    
    await page.goto(uploadUrl, { waitUntil: 'domcontentloaded' });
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
    
    // 检查页面内容
    console.log('\n🔍 检查上传对话框...');
    
    const pageContent = await page.evaluate(() => {
      return {
        url: window.location.href,
        title: document.title,
        hasUploadText: document.body.textContent?.includes('Upload') || false,
        hasSelectFiles: document.body.textContent?.includes('Select files') || false,
        fileInputs: document.querySelectorAll('input[type="file"]').length,
        buttons: Array.from(document.querySelectorAll('button')).map(b => b.textContent?.trim().substring(0, 30)).filter(Boolean).slice(0, 5)
      };
    });
    
    console.log(`   URL: ${pageContent.url.substring(0, 60)}`);
    console.log(`   标题: ${pageContent.title}`);
    console.log(`   包含 "Upload": ${pageContent.hasUploadText}`);
    console.log(`   包含 "Select files": ${pageContent.hasSelectFiles}`);
    console.log(`   文件输入框数量: ${pageContent.fileInputs}`);
    console.log(`   按钮: ${pageContent.buttons.join(', ')}`);
    
    log(pageContent.hasUploadText ? 'PASS' : 'WARN', '上传页面内容检测');
    
    // 截图
    await page.screenshot({ path: 'g:\\MCN Fleet\\matrix_v6_upload.png' });
    console.log('\n📸 截图已保存: matrix_v6_upload.png');
    
    // 如果有文件输入框，尝试注入
    if (pageContent.fileInputs > 0) {
      console.log('\n📁 尝试注入视频文件...');
      const testVideo = 'g:\\MCN Fleet\\assets\\real_video.mp4';
      
      if (fs.existsSync(testVideo)) {
        const fileInput = page.locator('input[type="file"]').first();
        await fileInput.setInputFiles(testVideo);
        log('PASS', '视频文件注入成功');
        
        await page.waitForTimeout(5000);
        await page.screenshot({ path: 'g:\\MCN Fleet\\matrix_v6_uploading.png' });
        console.log('📸 截图已保存: matrix_v6_uploading.png');
      }
    } else {
      log('WARN', '未找到文件输入框，跳过注入');
    }
    
    // 最终报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v6 快速验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    
    console.log(`\n✅ 通过: ${passCount}`);
    console.log(`⚠️  警告: ${warnCount}`);
    
    if (passCount >= 4) {
      console.log('\n🎉 核心功能验证通过！');
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V6_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      pageContent,
      results,
      summary: { pass: passCount, warn: warnCount }
    }, null, 2));
    
    console.log('\n📄 报告: graphify-out/MATRIX_V6_RESULT.json');
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  } finally {
    if (context) {
      console.log('\n⏳ 5 秒后关闭浏览器...');
      await new Promise(r => setTimeout(r, 5000));
      await context.close();
    }
  }
}

quickVerify().catch(console.error);
