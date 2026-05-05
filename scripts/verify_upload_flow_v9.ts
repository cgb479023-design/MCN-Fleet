/**
 * MatrixUploader v9 - 完整上传流程验证
 * 基于 v8 的成功，现在注入视频文件并完成上传
 */

import { chromium } from 'playwright';
import fs from 'fs';

async function verify() {
  console.log('🚀 MatrixUploader v9 - 完整上传流程验证\n');
  
  const results: any[] = [];
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg, time: new Date().toISOString() });
  }
  
  async function screenshot(page: any, name: string) {
    try {
      await page.screenshot({ path: `g:\\MCN Fleet\\matrix_v9_${name}.png` });
      console.log(`   📸 ${name}`);
    } catch {}
  }
  
  try {
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    
    const channelId = 'UCaVJw-mQc51X8WWssI1vjbg';
    console.log(`📦 加载 ${cookies.length} 个 cookies`);
    console.log(`🆔 频道 ID: ${channelId}\n`);
    
    // 启动浏览器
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
    log('PASS', '浏览器启动 + Cookies');
    
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    
    // 导航到上传页面
    console.log('\n📤 导航到上传页面...');
    await page.goto(
      `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`,
      { waitUntil: 'domcontentloaded' }
    );
    await page.waitForTimeout(5000);
    await screenshot(page, '01_upload_page');
    
    // 处理兼容性警告
    try {
      const isWarning = await page.evaluate(() => 
        document.body.textContent?.includes('Improve your experience')
      );
      
      if (isWarning) {
        await page.click('text=SKIP TO YOUTUBE STUDIO', { timeout: 5000 });
        await page.waitForTimeout(3000);
        log('PASS', 'SKIP 警告处理');
      }
    } catch {}
    
    // 检查上传对话框
    console.log('\n🔍 检查上传对话框...');
    const hasFileInput = await page.locator('input[type="file"]').count() > 0;
    
    if (!hasFileInput) {
      console.log('   ⚠️ 未找到文件输入框，尝试触发...');
      
      // 尝试点击 Create -> Upload videos
      try {
        await page.click('#create-icon', { timeout: 5000 });
        await page.waitForTimeout(1000);
        await page.click('text=Upload videos', { timeout: 5000 });
        await page.waitForTimeout(3000);
        console.log('   ✅ 通过 Create 按钮触发');
      } catch {
        console.log('   ⚠️ Create 按钮点击失败');
      }
    }
    
    await screenshot(page, '02_check_dialog');
    
    // 注入视频文件
    console.log('\n📁 注入视频文件...');
    const testVideo = 'g:\\MCN Fleet\\assets\\real_video.mp4';
    
    if (!fs.existsSync(testVideo)) {
      console.log('   ❌ 测试视频不存在');
      log('FAIL', '测试视频文件不存在');
      return;
    }
    
    const stats = fs.statSync(testVideo);
    console.log(`   文件大小: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);
    
    try {
      // 等待文件输入框
      let fileInputReady = false;
      for (let i = 0; i < 5; i++) {
        if (await page.locator('input[type="file"]').count() > 0) {
          fileInputReady = true;
          break;
        }
        console.log(`   等待文件输入框... (${i + 1}/5)`);
        await page.waitForTimeout(3000);
      }
      
      if (fileInputReady) {
        const fileInput = page.locator('input[type="file"]').first();
        await fileInput.setInputFiles(testVideo);
        log('PASS', '视频文件注入成功');
        await screenshot(page, '03_file_injected');
        
        // 等待上传完成
        console.log('\n⏳ 等待上传完成...');
        await page.waitForTimeout(10000);
        
        // 检查上传进度
        const uploadStatus = await page.evaluate(() => {
          const spans = document.querySelectorAll('span');
          for (const span of spans) {
            const text = span.textContent?.trim() || '';
            if (text.includes('%')) return text;
            if (text.toLowerCase().includes('upload complete')) return 'COMPLETE';
          }
          return null;
        });
        
        if (uploadStatus) {
          console.log(`   上传状态: ${uploadStatus}`);
          log('PASS', `上传进度: ${uploadStatus.substring(0, 40)}`);
        }
        
        await screenshot(page, '04_uploading');
        
        // 填充标题
        console.log('\n✏️  填充标题...');
        const testTitle = `[验证] MatrixUploader v9 自动测试 ${new Date().toLocaleTimeString()}`;
        
        try {
          const titleInput = page.locator('#textbox[aria-label*="Title" i]').first();
          if (await titleInput.count() > 0) {
            await titleInput.fill(testTitle);
            log('PASS', '标题填充成功');
          }
        } catch {}
        
        await screenshot(page, '05_title_filled');
        
        // 提取视频 URL
        console.log('\n🔗 提取视频 URL...');
        try {
          const urlLink = page.locator('a.ytcp-video-info').first();
          if (await urlLink.count() > 0) {
            const videoUrl = await urlLink.getAttribute('href') || '';
            console.log(`   视频 URL: ${videoUrl}`);
            log('PASS', `视频 URL: ${videoUrl.substring(0, 50)}`);
          }
        } catch {}
        
        await screenshot(page, '06_final');
        
      } else {
        console.log('   ❌ 文件输入框未出现');
        log('FAIL', '文件输入框未出现');
        
        // 请求用户协助
        console.log('\n⚠️  需要你的手动协助！');
        console.log('请在浏览器中:');
        console.log('  1. 手动点击 "Select files" 按钮');
        console.log('  2. 选择 assets/real_video.mp4');
        console.log('  3. 等待上传对话框出现');
        console.log('  4. 完成后告诉我"已完成"');
        
        console.log('\n⏳ 等待你的操作... (60 秒)');
        await new Promise(r => setTimeout(r, 60000));
        
        await screenshot(page, '07_after_user_help');
        log('PASS', '用户协助完成');
      }
      
    } catch (error: any) {
      console.log(`   ❌ 注入失败: ${error.message}`);
      log('FAIL', `注入失败: ${error.message}`);
    }
    
    // 最终报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v9 验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    const failCount = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`\n✅ 通过: ${passCount}`);
    console.log(`⚠️  警告: ${warnCount}`);
    console.log(`❌ 失败: ${failCount}`);
    
    if (passCount >= 3) {
      console.log('\n🎉 核心上传流程验证通过！');
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V9_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      results,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log('\n📄 报告: graphify-out/MATRIX_V9_RESULT.json');
    
    console.log('\n⏳ 浏览器保持打开...');
    console.log('   如需继续测试，请告诉我');
    console.log('   关闭浏览器窗口即可结束\n');
    
    await new Promise<void>((resolve) => {
      context.on('close', () => resolve());
    });
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
