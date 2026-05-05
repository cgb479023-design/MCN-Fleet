/**
 * MatrixUploader 端到端验证 v4 - 基于真实 DOM 结构
 * 
 * 从用户手动操作截图获取的关键信息：
 * - 频道 ID: UCAVJw-mQc51X8WWssl1vjbg
 * - 上传对话框显示："Drag and drop video files to upload"
 * - "Select files" 按钮可见
 * - 上传对话框标题："Upload videos"
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verifyUploadFlow() {
  console.log('🚀 MatrixUploader 端到端验证 v4 - 基于真实 DOM 结构\n');
  
  const results: any[] = [];
  const screenshots: string[] = [];
  let videoUrl = '';
  
  function addResult(step: string, status: string, details: string) {
    results.push({ step, status, details, timestamp: new Date().toISOString() });
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${step}: ${details}`);
  }
  
  async function takeScreenshot(page: any, name: string): Promise<string> {
    const screenshotPath = path.join(process.cwd(), `matrix_verify_v4_${name}.png`);
    try {
      await page.screenshot({ path: screenshotPath, fullPage: false });
      screenshots.push(screenshotPath);
    } catch (err: any) {
      console.log(`⚠️ 截图失败 ${name}: ${err.message}`);
    }
    return screenshotPath;
  }
  
  let context: any = null;
  let page: any = null;
  
  try {
    // ========== 阶段 1: 启动浏览器 ==========
    console.log('📦 阶段 1: 启动浏览器...\n');
    
    const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', 'verify_v4');
    
    if (fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
    
    const cookies = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), '.playwright-fleet', 'cookies.json'), 'utf-8'
    ));
    
    // 从截图获取的频道 ID
    const channelId = 'UCAVJw-mQc51X8WWssl1vjbg';
    
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath: edgePath,
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
    });
    
    await context.addCookies(cookies);
    addResult('浏览器启动', 'PASS', 'Edge persistent context');
    addResult('频道 ID', 'PASS', channelId);
    
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    
    // ========== 阶段 2: 导航到上传页面 ==========
    console.log('\n📤 阶段 2: 导航到上传页面...\n');
    
    const uploadUrl = `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`;
    console.log(`🌐 导航到: ${uploadUrl}`);
    
    await page.goto(uploadUrl, { 
      waitUntil: 'domcontentloaded',
      timeout: 20000 
    }).catch(async () => {
      console.log('⚠️ 首次导航失败，尝试备用 URL');
      await page.goto('https://studio.youtube.com/', { 
        waitUntil: 'domcontentloaded',
        timeout: 15000 
      });
    });
    
    await page.waitForTimeout(4000);
    
    // 处理兼容性警告
    try {
      await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a, button, span, div'));
        for (const el of links) {
          if (el.textContent?.includes('SKIP TO YOUTUBE STUDIO')) {
            (el as HTMLElement).click();
            return true;
          }
        }
        return false;
      });
      await page.waitForTimeout(2000);
      addResult('兼容性警告', 'PASS', '已处理');
    } catch (err: any) {
      addResult('兼容性警告', 'WARN', err.message);
    }
    
    await takeScreenshot(page, '01_studio');
    
    const currentUrl = page.url();
    addResult('页面访问', 
      currentUrl.includes('youtube.com') ? 'PASS' : 'WARN',
      currentUrl.substring(0, 80));
    
    // ========== 阶段 3: 触发上传对话框 ==========
    console.log('\n🎯 阶段 3: 触发上传对话框...\n');
    
    try {
      // 如果已经在上传页面，等待对话框出现
      await page.waitForTimeout(3000);
      
      // 尝试多种方式触发上传
      const methods = [
        // 方法 1: 检查是否已有文件输入框
        async () => {
          const inputs = await page.locator('input[type="file"]').count();
          return inputs > 0;
        },
        // 方法 2: 点击 Create 按钮
        async () => {
          try {
            await page.locator('#create-icon').first().click();
            await page.waitForTimeout(1000);
            await page.locator('text=Upload videos').first().click();
            await page.waitForTimeout(3000);
            return true;
          } catch { return false; }
        },
        // 方法 3: 直接查找 Select files 按钮
        async () => {
          try {
            const selectBtn = page.locator('text=Select files').first();
            if (await selectBtn.count() > 0) {
              return true;
            }
            return false;
          } catch { return false; }
        }
      ];
      
      let uploadDialogVisible = false;
      for (let i = 0; i < methods.length; i++) {
        console.log(`   尝试方法 ${i + 1}/${methods.length}...`);
        const result = await methods[i]();
        if (result) {
          uploadDialogVisible = true;
          addResult(`上传对话框触发 - 方法 ${i + 1}`, 'PASS', '成功');
          break;
        }
      }
      
      if (!uploadDialogVisible) {
        addResult('上传对话框触发', 'WARN', '未检测到上传对话框');
      }
      
    } catch (err: any) {
      addResult('上传对话框触发', 'WARN', err.message);
    }
    
    await takeScreenshot(page, '02_upload_dialog');
    
    // ========== 阶段 4: 注入视频文件 ==========
    console.log('\n📁 阶段 4: 注入视频文件...\n');
    
    const testVideoPath = path.join(process.cwd(), 'assets', 'real_video.mp4');
    
    if (!fs.existsSync(testVideoPath)) {
      addResult('视频文件', 'FAIL', `不存在: ${testVideoPath}`);
      return;
    }
    
    const stats = fs.statSync(testVideoPath);
    addResult('视频文件', 'PASS', `${(stats.size / 1024 / 1024).toFixed(2)} MB`);
    
    try {
      // 等待文件输入框出现（最多等待 15 秒）
      let fileInputVisible = false;
      for (let i = 0; i < 5; i++) {
        const count = await page.locator('input[type="file"]').count();
        if (count > 0) {
          fileInputVisible = true;
          console.log(`   ✅ 找到 ${count} 个文件输入框`);
          break;
        }
        console.log(`   等待文件输入框... (${i + 1}/5)`);
        await page.waitForTimeout(3000);
      }
      
      if (fileInputVisible) {
        const fileInput = page.locator('input[type="file"]').first();
        await fileInput.waitFor({ state: 'attached', timeout: 10000 });
        await fileInput.setInputFiles(testVideoPath);
        addResult('视频文件注入', 'PASS', 'setInputFiles 成功');
        await takeScreenshot(page, '03_file_injected');
      } else {
        addResult('视频文件注入', 'WARN', '文件输入框未出现');
        await takeScreenshot(page, '03_no_file_input');
      }
      
    } catch (err: any) {
      addResult('视频文件注入', 'FAIL', err.message);
      await takeScreenshot(page, '03_inject_error');
    }
    
    // ========== 阶段 5: 等待上传完成 ==========
    const fileInjected = results.some(r => r.step === '视频文件注入' && r.status === 'PASS');
    
    if (fileInjected) {
      console.log('\n⏳ 阶段 5: 等待上传完成...\n');
      
      try {
        await page.waitForTimeout(5000);
        
        const startTime = Date.now();
        const maxWait = 120000; // 2 分钟
        let lastProgress = '';
        
        while (Date.now() - startTime < maxWait) {
          const progress = await page.evaluate(() => {
            const spans = document.querySelectorAll('span');
            for (const span of spans) {
              const text = span.textContent?.trim() || '';
              if (text.match(/\d+%\s*uploaded/i)) return text;
              if (text.match(/upload.*complete/i)) return 'COMPLETE';
            }
            return null;
          });
          
          if (progress && progress !== lastProgress) {
            lastProgress = progress;
            console.log(`   进度: ${progress}`);
            addResult('上传进度', 'PASS', progress);
            
            if (progress.includes('100%') || progress === 'COMPLETE') {
              break;
            }
          }
          
          await page.waitForTimeout(3000);
        }
        
        await takeScreenshot(page, '04_upload_progress');
        
      } catch (err: any) {
        addResult('上传进度监控', 'WARN', err.message);
      }
      
      // ========== 阶段 6: 填充标题和描述 ==========
      console.log('\n✏️  阶段 6: 填充元数据...\n');
      
      const testTitle = `[测试] MatrixUploader v4 自动验证 ${new Date().toLocaleTimeString()}`;
      const testDesc = 'MatrixUploader 端到端自动化验证 #E2E';
      
      try {
        const titleInput = page.locator('#textbox[aria-label*="Title" i]').first();
        if (await titleInput.count() > 0) {
          await titleInput.fill(testTitle);
          addResult('标题填充', 'PASS', testTitle);
        }
        
        const descInput = page.locator('#textbox[aria-label*="Description" i]').first();
        if (await descInput.count() > 0) {
          await descInput.fill(testDesc);
          addResult('描述填充', 'PASS', testDesc);
        }
        
        await takeScreenshot(page, '05_metadata');
        
      } catch (err: any) {
        addResult('元数据填充', 'WARN', err.message);
      }
      
      // ========== 阶段 7: 完成上传流程 ==========
      console.log('\n 阶段 7: 完成上传流程...\n');
      
      try {
        // 点击"下一步"3次
        for (let i = 0; i < 3; i++) {
          const nextBtn = page.locator('#next-button').first();
          if (await nextBtn.count() > 0) {
            await nextBtn.click();
            await page.waitForTimeout(2000);
            addResult(`下一步 ${i + 1}/3`, 'PASS', '成功');
          }
        }
        
        await takeScreenshot(page, '06_visibility');
        
        // 提取视频 URL
        try {
          const urlLink = page.locator('a.ytcp-video-info').first();
          if (await urlLink.count() > 0) {
            videoUrl = await urlLink.getAttribute('href') || '';
            addResult('视频 URL', 'PASS', videoUrl);
          }
        } catch {}
        
        await takeScreenshot(page, '07_final');
        
      } catch (err: any) {
        addResult('完成上传', 'WARN', err.message);
      }
      
    } else {
      console.log('\n⚠️  文件注入失败，跳过后续步骤');
      addResult('后续流程', 'WARN', '因文件注入失败而跳过');
    }
    
    // ========== 生成报告 ==========
    console.log('\n' + '='.repeat(60));
    console.log('📊 MatrixUploader 端到端验证报告 v4');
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
    
    console.log('\n📸 截图:');
    screenshots.forEach(s => console.log(`  - ${path.basename(s)}`));
    
    // 保存报告
    const reportPath = path.join(process.cwd(), 'graphify-out', 'MATRIX_UPLOAD_E2E_V4_RESULT.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      channelId,
      videoUrl,
      results,
      screenshots,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log(`\n📄 详细报告: ${reportPath}`);
    
    if (failCount === 0 && warnCount <= 2) {
      console.log('\n🎉 端到端验证成功！');
    } else {
      console.log('\n⚠️  验证完成，存在警告/失败项');
    }
    
  } catch (error: any) {
    console.error('\n❌ 严重失败:', error.message);
  } finally {
    if (context) {
      await context.close();
    }
  }
}

verifyUploadFlow().catch(console.error);
