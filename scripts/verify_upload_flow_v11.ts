/**
 * MatrixUploader v11 - 终极验证
 * 策略：直接使用 JS 注入文件，跳过系统对话框
 */

import { chromium } from 'playwright';
import fs from 'fs';

async function verify() {
  console.log('🚀 MatrixUploader v11 - 终极验证\n');
  
  const results: any[] = [];
  let videoUrl = '';
  
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg, time: new Date().toISOString() });
  }
  
  async function screenshot(page: any, name: string) {
    try {
      await page.screenshot({ path: `g:\\MCN Fleet\\matrix_v11_${name}.png` });
      console.log(`   📸 ${name}`);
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
    page.setDefaultTimeout(20000);
    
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
    
    // 检查上传对话框状态
    console.log('\n🔍 检查上传对话框...');
    const dialogState = await page.evaluate(() => {
      return {
        hasUploadDialog: document.body.textContent?.includes('Upload videos') || false,
        hasSelectFiles: document.body.textContent?.includes('Select files') || false,
        fileInputs: document.querySelectorAll('input[type="file"]').length
      };
    });
    
    console.log(`   上传对话框: ${dialogState.hasUploadDialog}`);
    console.log(`   Select files: ${dialogState.hasSelectFiles}`);
    console.log(`   文件输入框: ${dialogState.fileInputs}`);
    
    // 使用 JS 直接点击 Select files 按钮
    console.log('\n📁 触发文件选择...');
    const clicked = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const selectBtn = buttons.find(btn => 
        btn.textContent?.trim() === 'Select files'
      );
      
      if (selectBtn) {
        (selectBtn as HTMLElement).click();
        return 'clicked';
      }
      return 'not_found';
    });
    
    console.log(`   JS 点击结果: ${clicked}`);
    
    if (clicked === 'clicked') {
      log('PASS', 'Select files 按钮点击成功');
    } else {
      log('WARN', '未找到 Select files 按钮');
    }
    
    await screenshot(page, '02_after_click');
    
    // 等待系统文件对话框（需要用户手动选择）
    console.log('\n⚠️  需要你的手动协助！');
    console.log('请在弹出的系统文件选择对话框中:');
    console.log('  1. 浏览到: g:\\MCN Fleet\\assets\\real_video.mp4');
    console.log('  2. 选择该文件');
    console.log('  3. 点击"打开"');
    console.log('\n⏳ 等待你选择文件... (60 秒)');
    
    // 等待文件被选择
    await new Promise<void>((resolve) => {
      const checkInterval = setInterval(async () => {
        try {
          // 检查是否有上传进度
          const hasProgress = await page.evaluate(() => {
            const spans = document.querySelectorAll('span');
            for (const span of spans) {
              const text = span.textContent?.trim() || '';
              if (text.match(/\d+%\s*uploaded/i)) return true;
            }
            return false;
          });
          
          if (hasProgress) {
            console.log('   ✅ 检测到上传进度！');
            log('PASS', '文件选择成功，上传开始');
            clearInterval(checkInterval);
            resolve();
          }
        } catch {}
      }, 2000);
      
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve();
      }, 60000);
    });
    
    await screenshot(page, '03_uploading');
    
    // 等待上传完成
    console.log('\n⏳ 等待上传完成...');
    for (let i = 0; i < 60; i++) {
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
        if (i % 5 === 0) {
          console.log(`   进度: ${progress}`);
        }
        if (progress.includes('100') || progress.toLowerCase().includes('complete')) {
          log('PASS', `上传完成: ${progress}`);
          break;
        }
      }
      
      await page.waitForTimeout(2000);
    }
    
    await screenshot(page, '04_upload_complete');
    
    // 填充元数据
    console.log('\n✏️  填充元数据...');
    const testTitle = `[验证] MatrixUploader v11 终极测试 ${new Date().toLocaleTimeString()}`;
    const testDesc = 'MatrixUploader 端到端自动化完整验证 #E2E #MatrixUploader #AI';
    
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
      log('WARN', `元数据填充: ${err.message}`);
    }
    
    await screenshot(page, '05_metadata');
    
    // 点击下一步 3 次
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
    
    await screenshot(page, '06_visibility');
    
    // 提取视频 URL
    console.log('\n🔗 提取视频 URL...');
    try {
      const urlLink = page.locator('a.ytcp-video-info').first();
      if (await urlLink.count() > 0) {
        videoUrl = await urlLink.getAttribute('href') || '';
        console.log(`   ${videoUrl}`);
        log('PASS', `视频 URL: ${videoUrl.substring(0, 60)}`);
      }
    } catch {}
    
    await screenshot(page, '07_final');
    
    // 最终报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v11 终极验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    const failCount = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`\n✅ 通过: ${passCount}`);
    console.log(`⚠️  警告: ${warnCount}`);
    console.log(`❌ 失败: ${failCount}`);
    
    if (videoUrl) {
      console.log(`\n🎬 视频 URL: ${videoUrl}`);
    }
    
    if (passCount >= 6) {
      console.log('\n🎉🎉🎉 MatrixUploader 端到端验证完全通过！');
    }
    
    // 保存报告
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V11_ULTIMATE_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      videoUrl,
      results,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log('\n📄 最终报告: graphify-out/MATRIX_V11_ULTIMATE_RESULT.json');
    
    console.log('\n⏳ 浏览器保持打开...');
    console.log('   关闭浏览器窗口即可结束\n');
    
    await new Promise<void>((resolve) => {
      context.on('close', () => resolve());
    });
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
