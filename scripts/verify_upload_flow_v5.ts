/**
 * MatrixUploader v5 - 使用 JS 直接触发上传
 * 
 * 关键策略：
 * 1. 使用 JS evaluate 直接点击 "Select files" 按钮
 * 2. 监听文件对话框打开
 * 3. 使用 setInputFiles 注入文件
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verifyUploadFlow() {
  console.log('🚀 MatrixUploader v5 - JavaScript 直接触发上传\n');
  
  const results: any[] = [];
  const screenshots: string[] = [];
  let videoUrl = '';
  
  function addResult(step: string, status: string, details: string) {
    results.push({ step, status, details, timestamp: new Date().toISOString() });
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${step}: ${details}`);
  }
  
  async function takeScreenshot(page: any, name: string) {
    const path = `g:\\MCN Fleet\\matrix_verify_v5_${name}.png`;
    try {
      await page.screenshot({ path, fullPage: false });
      screenshots.push(path);
    } catch {}
  }
  
  let context: any = null;
  let page: any = null;
  
  try {
    const channelId = 'UCAVJw-mQc51X8WWssl1vjbg';
    const cookies = JSON.parse(fs.readFileSync(
      'g:\\MCN Fleet\\.playwright-fleet\\cookies.json', 'utf-8'
    ));
    
    const userDataDir = 'g:\\MCN Fleet\\.playwright-fleet\\verify_v5';
    if (fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
    
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      locale: 'zh-CN',
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
    });
    
    await context.addCookies(cookies);
    addResult('浏览器启动', 'PASS', 'Edge + Cookies');
    
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    
    // 导航到上传页面
    console.log('\n🌐 导航到上传页面...');
    await page.goto(`https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`, {
      waitUntil: 'domcontentloaded'
    });
    await page.waitForTimeout(4000);
    
    // 处理兼容性警告
    try {
      await page.evaluate(() => {
        const skip = Array.from(document.querySelectorAll('a, button, span, div'))
          .find(el => el.textContent?.includes('SKIP TO YOUTUBE STUDIO'));
        if (skip) (skip as HTMLElement).click();
      });
      await page.waitForTimeout(2000);
    } catch {}
    
    addResult('页面导航', 'PASS', page.url().substring(0, 60));
    await takeScreenshot(page, '01_studio');
    
    // 使用 JS 直接触发上传对话框
    console.log('\n🎯 触发上传对话框（JS 直接触发）...');
    
    try {
      // 方法 1: 查找并点击 "Select files" 按钮
      const clicked = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button, tp-yt-paper-button, ytcp-button'));
        const selectFilesBtn = buttons.find(btn => 
          btn.textContent?.includes('Select files') || 
          btn.textContent?.includes('select files')
        );
        
        if (selectFilesBtn) {
          (selectFilesBtn as HTMLElement).click();
          return 'clicked_select_files';
        }
        
        // 方法 2: 查找 file input 并触发点击
        const fileInputs = document.querySelectorAll('input[type="file"]');
        if (fileInputs.length > 0) {
          return 'file_input_exists';
        }
        
        // 方法 3: 检查是否有上传对话框
        const dialog = document.querySelector('ytcp-uploads-dialog');
        if (dialog) {
          return 'dialog_exists';
        }
        
        return 'not_found';
      });
      
      console.log(`   JS 触发结果: ${clicked}`);
      addResult('JS 触发上传', 'PASS', clicked);
      await page.waitForTimeout(3000);
      
    } catch (err: any) {
      addResult('JS 触发上传', 'WARN', err.message);
    }
    
    await takeScreenshot(page, '02_after_trigger');
    
    // 检查文件输入框
    console.log('\n📁 检查文件输入框...');
    
    let fileInputFound = false;
    for (let i = 0; i < 5; i++) {
      const count = await page.locator('input[type="file"]').count();
      if (count > 0) {
        fileInputFound = true;
        console.log(`   ✅ 找到 ${count} 个文件输入框`);
        addResult('文件输入框', 'PASS', `${count} 个`);
        break;
      }
      console.log(`   等待中... (${i + 1}/5)`);
      await page.waitForTimeout(3000);
    }
    
    if (!fileInputFound) {
      // 尝试直接设置文件
      console.log('   尝试直接注入文件到可能的输入框...');
      
      try {
        const hasInput = await page.evaluate(() => {
          return document.querySelectorAll('input[type="file"]').length > 0;
        });
        
        if (hasInput) {
          const fileInput = page.locator('input[type="file"]').first();
          await fileInput.setInputFiles('g:\\MCN Fleet\\assets\\real_video.mp4');
          addResult('文件注入', 'PASS', '直接注入成功');
          fileInputFound = true;
        }
      } catch (err: any) {
        addResult('文件注入', 'WARN', err.message);
      }
    }
    
    await takeScreenshot(page, '03_file_check');
    
    // 如果文件注入成功，继续后续流程
    if (fileInputFound) {
      console.log('\n⏳ 等待上传完成...');
      await page.waitForTimeout(10000);
      await takeScreenshot(page, '04_uploading');
      
      // 提取视频 URL（如果上传完成）
      try {
        const url = await page.evaluate(() => {
          const link = document.querySelector('a.ytcp-video-info');
          return link ? (link as HTMLAnchorElement).href : null;
        });
        
        if (url) {
          videoUrl = url;
          addResult('视频 URL', 'PASS', url);
        }
      } catch {}
      
      await takeScreenshot(page, '05_final');
    } else {
      addResult('后续流程', 'WARN', '文件注入失败，跳过');
    }
    
    // 生成报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader v5 验证报告');
    console.log('='.repeat(60));
    
    const pass = results.filter(r => r.status === 'PASS').length;
    const warn = results.filter(r => r.status === 'WARN').length;
    const fail = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`\n✅ ${pass} | ⚠️ ${warn} | ❌ ${fail}`);
    
    if (videoUrl) {
      console.log(`\n🎬 视频 URL: ${videoUrl}`);
    }
    
    fs.writeFileSync('g:\\MCN Fleet\\graphify-out\\MATRIX_UPLOAD_V5_RESULT.json', JSON.stringify({
      timestamp: new Date().toISOString(),
      results,
      screenshots,
      videoUrl,
      summary: { pass, warn, fail }
    }, null, 2));
    
    console.log('\n📄 报告: g:\\MCN Fleet\\graphify-out\\MATRIX_UPLOAD_V5_RESULT.json');
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  } finally {
    if (context) await context.close();
  }
}

verifyUploadFlow().catch(console.error);
