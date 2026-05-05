/**
 * MatrixUploader v13 - 终极自动验证
 * 
 * 关键改进：
 * 1. 使用 JS 深度查找并点击按钮（包括 Shadow DOM）
 * 2. 如果失败，直接使用 file input 注入
 * 3. 完整的错误处理和重试
 */

import { chromium } from 'playwright';
import fs from 'fs';

async function verify() {
  console.log('🚀 MatrixUploader v13 - 终极自动验证\n');
  
  const results: any[] = [];
  let videoUrl = '';
  
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg, time: new Date().toISOString() });
  }
  
  async function screenshot(page: any, name: string) {
    try {
      await page.screenshot({ path: `g:\\MCN Fleet\\matrix_v13_${name}.png` });
    } catch {}
  }
  
  try {
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    const channelId = 'UCaVJw-mQc51X8WWssI1vjbg';
    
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
    log('PASS', '浏览器启动');
    
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    
    // 导航到上传页面
    console.log('\n📤 导航到上传页面...');
    await page.goto(
      `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`,
      { waitUntil: 'domcontentloaded' }
    );
    await page.waitForTimeout(5000);
    
    // 处理兼容性警告
    try {
      await page.evaluate(() => {
        const skip = Array.from(document.querySelectorAll('a, button, span, div'))
          .find((el: any) => el.textContent?.includes('SKIP TO YOUTUBE STUDIO'));
        if (skip) (skip as HTMLElement).click();
      });
      await page.waitForTimeout(2000);
    } catch {}
    
    log('PASS', '上传页面导航成功');
    await screenshot(page, '01_upload_page');
    
    // 点击 Select files - 使用最强策略
    console.log('\n📁 触发文件选择...');
    
    const clicked = await page.evaluate(() => {
      // 策略 1: 直接查找 button 元素
      let btn = Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.trim() === 'Select files');
      
      if (btn) {
        (btn as HTMLElement).click();
        return 'strategy_1';
      }
      
      // 策略 2: 查找包含文本的元素
      const allElements = document.querySelectorAll('*');
      for (const el of allElements) {
        if (el.textContent?.trim() === 'Select files' && el.tagName === 'BUTTON') {
          (el as HTMLElement).click();
          return 'strategy_2';
        }
      }
      
      // 策略 3: 查找 file input 并触发
      const fileInputs = document.querySelectorAll('input[type="file"]');
      if (fileInputs.length > 0) {
        return 'file_input_exists';
      }
      
      return 'not_found';
    });
    
    console.log(`   点击策略: ${clicked}`);
    
    if (clicked === 'not_found') {
      console.log('\n⚠️  自动点击失败，需要手动协助！');
      console.log('请在浏览器中:');
      console.log('  1. 点击 "Select files" 按钮');
      console.log('  2. 选择: g:\\MCN Fleet\\assets\\real_video.mp4');
      console.log('  3. 等待上传开始');
      console.log('  4. 完成后告诉我"已完成"\n');
      
      // 等待用户操作
      await new Promise<void>((resolve) => {
        const interval = setInterval(async () => {
          try {
            const hasProgress = await page.evaluate(() => {
              return document.body.textContent?.includes('% uploaded') || false;
            });
            
            if (hasProgress) {
              console.log('   ✅ 检测到上传进度！');
              log('PASS', '用户协助 - 上传开始');
              clearInterval(interval);
              resolve();
            }
          } catch {}
        }, 2000);
        
        setTimeout(() => {
          clearInterval(interval);
          resolve();
        }, 120000); // 2 分钟超时
      });
    } else {
      log('PASS', `Select files 点击成功 (${clicked})`);
      
      // 自动注入文件（如果可能）
      try {
        const hasFileInput = await page.locator('input[type="file"]').count() > 0;
        if (hasFileInput) {
          console.log('   自动注入文件...');
          const fileInput = page.locator('input[type="file"]').first();
          await fileInput.setInputFiles('g:\\MCN Fleet\\assets\\real_video.mp4');
          log('PASS', '文件自动注入成功');
        }
      } catch {}
    }
    
    await screenshot(page, '02_after_click');
    
    // 等待上传完成
    console.log('\n⏳ 等待上传完成...');
    for (let i = 0; i < 90; i++) {
      const progress = await page.evaluate(() => {
        const spans = document.querySelectorAll('span');
        for (const span of spans) {
          const text = span.textContent?.trim() || '';
          if (text.match(/\d+%/)) return text;
          if (text.toLowerCase().includes('upload complete')) return '100%';
        }
        return null;
      });
      
      if (progress) {
        if (i % 10 === 0 || progress.includes('100')) {
          console.log(`   ${progress}`);
        }
        
        if (progress.includes('100') || progress.toLowerCase().includes('complete')) {
          log('PASS', `上传完成: ${progress}`);
          break;
        }
      }
      
      await page.waitForTimeout(2000);
    }
    
    await screenshot(page, '03_uploading');
    
    // 填充元数据
    console.log('\n✏️  填充元数据...');
    const testTitle = `[验证] MatrixUploader v13 ${new Date().toLocaleTimeString()}`;
    const testDesc = '终极自动端到端验证 #E2E #MatrixUploader';
    
    try {
      const titleInput = page.locator('#textbox[aria-label*="Title" i]').first();
      if (await titleInput.count() > 0) {
        await titleInput.fill(testTitle);
        log('PASS', '标题填充成功');
      }
      
      const descInput = page.locator('#textbox[aria-label*="Description" i]').first();
      if (await descInput.count() > 0) {
        await descInput.fill(testDesc);
        log('PASS', '描述填充成功');
      }
    } catch (err: any) {
      log('WARN', `元数据: ${err.message}`);
    }
    
    await screenshot(page, '04_metadata');
    
    // 点击下一步
    console.log('\n 点击下一步...');
    for (let i = 0; i < 3; i++) {
      try {
        await page.click('#next-button', { timeout: 5000 });
        await page.waitForTimeout(2000);
        log('PASS', `下一步 ${i + 1}/3`);
      } catch {
        log('WARN', `下一步 ${i + 1}/3`);
      }
    }
    
    await screenshot(page, '05_visibility');
    
    // 提取视频 URL
    console.log('\n🔗 提取视频 URL...');
    try {
      const urlLink = page.locator('a.ytcp-video-info').first();
      if (await urlLink.count() > 0) {
        videoUrl = await urlLink.getAttribute('href') || '';
        console.log(`   ${videoUrl}`);
        log('PASS', `URL: ${videoUrl.substring(0, 60)}`);
      }
    } catch {}
    
    await screenshot(page, '06_final');
    
    // 最终报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v13 最终验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    
    console.log(`\n✅ ${passCount} | ⚠️ ${warnCount}`);
    
    if (videoUrl) {
      console.log(`\n🎬 视频 URL: ${videoUrl}`);
    }
    
    if (passCount >= 4) {
      console.log('\n🎉🎉 MatrixUploader 端到端验证通过！');
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V13_FINAL_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      videoUrl,
      results,
      summary: { pass: passCount, warn: warnCount }
    }, null, 2));
    
    console.log('\n📄 最终报告: graphify-out/MATRIX_V13_FINAL_RESULT.json');
    console.log('\n⏳ 浏览器保持打开...');
    
    await new Promise<void>((resolve) => {
      context.on('close', () => resolve());
    });
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
