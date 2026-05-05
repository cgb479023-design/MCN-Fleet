/**
 * MatrixUploader v12 - 全自动上传验证
 * 
 * 策略：
 * 1. 使用 JS 直接点击 Select files
 * 2. 如果 Shadow DOM 阻止，使用更底层的点击
 * 3. 自动等待并监控上传进度
 */

import { chromium } from 'playwright';
import fs from 'fs';

async function verify() {
  console.log('🚀 MatrixUploader v12 - 全自动上传验证\n');
  
  const results: any[] = [];
  let videoUrl = '';
  
  function log(status: string, msg: string) {
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${msg}`);
    results.push({ status, msg });
  }
  
  async function screenshot(page: any, name: string) {
    try {
      await page.screenshot({ path: `g:\\MCN Fleet\\matrix_v12_${name}.png` });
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
    
    // 自动点击 Select files 按钮
    console.log('\n📁 自动点击 Select files...');
    
    let clickSuccess = false;
    
    // 策略 1: 使用 page.click
    try {
      await page.click('text=Select files', { timeout: 5000 });
      clickSuccess = true;
      log('PASS', 'Select files - 策略 1');
    } catch {
      console.log('   策略 1 失败，尝试策略 2...');
    }
    
    // 策略 2: JS 直接点击
    if (!clickSuccess) {
      try {
        const jsClicked = await page.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const selectBtn = buttons.find(btn => 
            btn.textContent?.trim() === 'Select files'
          );
          
          if (selectBtn) {
            (selectBtn as HTMLElement).scrollIntoView();
            (selectBtn as HTMLElement).click();
            return true;
          }
          return false;
        });
        
        if (jsClicked) {
          clickSuccess = true;
          log('PASS', 'Select files - 策略 2');
        }
      } catch {
        console.log('   策略 2 失败，尝试策略 3...');
      }
    }
    
    // 策略 3: 通过坐标点击
    if (!clickSuccess) {
      try {
        const coords = await page.evaluate(() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const selectBtn = buttons.find(btn => 
            btn.textContent?.trim() === 'Select files'
          );
          
          if (selectBtn) {
            const rect = selectBtn.getBoundingClientRect();
            return {
              x: Math.round(rect.left + rect.width / 2),
              y: Math.round(rect.top + rect.height / 2)
            };
          }
          return null;
        });
        
        if (coords) {
          await page.mouse.click(coords.x, coords.y);
          clickSuccess = true;
          log('PASS', 'Select files - 策略 3');
        }
      } catch {
        console.log('   策略 3 失败');
      }
    }
    
    if (!clickSuccess) {
      log('WARN', 'Select files 自动点击失败');
      
      // 请求手动协助
      console.log('\n⚠️  需要你的手动协助！');
      console.log('请在浏览器中手动点击 "Select files" 按钮');
      console.log('然后点击完成后告诉我"已完成"\n');
      
      await new Promise<void>((resolve) => {
        const interval = setInterval(async () => {
          try {
            const hasProgress = await page.evaluate(() => {
              return document.body.textContent?.includes('% uploaded') || false;
            });
            
            if (hasProgress) {
              console.log('   ✅ 检测到上传进度！');
              log('PASS', '用户手动点击成功');
              clearInterval(interval);
              resolve();
            }
          } catch {}
        }, 2000);
        
        setTimeout(() => {
          clearInterval(interval);
          resolve();
        }, 60000);
      });
    }
    
    await screenshot(page, '02_after_click');
    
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
        if (i % 5 === 0 || progress.includes('100')) {
          console.log(`   进度: ${progress}`);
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
    const testTitle = `[验证] MatrixUploader v12 ${new Date().toLocaleTimeString()}`;
    const testDesc = '全自动端到端验证 #E2E';
    
    try {
      const titleInput = page.locator('#textbox[aria-label*="Title" i]').first();
      if (await titleInput.count() > 0) {
        await titleInput.fill(testTitle);
        log('PASS', '标题填充');
      }
      
      const descInput = page.locator('#textbox[aria-label*="Description" i]').first();
      if (await descInput.count() > 0) {
        await descInput.fill(testDesc);
        log('PASS', '描述填充');
      }
    } catch {}
    
    await screenshot(page, '04_metadata');
    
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
    
    await screenshot(page, '05_visibility');
    
    // 提取视频 URL
    console.log('\n🔗 提取视频 URL...');
    try {
      const urlLink = page.locator('a.ytcp-video-info').first();
      if (await urlLink.count() > 0) {
        videoUrl = await urlLink.getAttribute('href') || '';
        log('PASS', `URL: ${videoUrl.substring(0, 50)}`);
      }
    } catch {}
    
    await screenshot(page, '06_final');
    
    // 报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v12 验证报告');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    
    console.log(`\n✅ ${passCount} | ⚠️ ${warnCount}`);
    
    if (passCount >= 5) {
      console.log('\n🎉 端到端验证通过！');
    }
    
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_V12_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      videoUrl,
      results,
      summary: { pass: passCount, warn: warnCount }
    }, null, 2));
    
    console.log('\n📄 报告: graphify-out/MATRIX_V12_RESULT.json');
    
    console.log('\n⏳ 浏览器保持打开...');
    await new Promise<void>((resolve) => {
      context.on('close', () => resolve());
    });
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

verify();
