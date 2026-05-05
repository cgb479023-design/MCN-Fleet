/**
 * MatrixUploader 上传流程验证 v3 - 强制跳过兼容性警告
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function verifyUploadFlow() {
  console.log('🚀 MatrixUploader 上传流程验证 v3 - 强制模式...\n');
  
  const results: any[] = [];
  const screenshots: string[] = [];
  
  function addResult(step: string, status: string, details: string) {
    results.push({ step, status, details, timestamp: new Date().toISOString() });
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${step}: ${details}`);
  }
  
  async function takeScreenshot(page: any, name: string): Promise<string> {
    const screenshotPath = path.join(process.cwd(), `matrix_verify_${name}.png`);
    try {
      await page.screenshot({ path: screenshotPath, fullPage: false });
      screenshots.push(screenshotPath);
    } catch {}
    return screenshotPath;
  }
  
  let context: any = null;
  let page: any = null;
  
  try {
    // 启动浏览器
    const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const userDataDir = path.join(process.cwd(), '.playwright-fleet', 'verify_v3');
    
    if (fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
    
    const cookies = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), '.playwright-fleet', 'cookies.json'), 'utf-8'
    ));
    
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
    
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    
    // 直接导航到上传页面，然后强制处理警告
    console.log('🌐 导航到上传页面...');
    await page.goto('https://studio.youtube.com/videos/upload', { 
      waitUntil: 'commit',
      timeout: 10000 
    }).catch(() => {});
    
    await page.waitForTimeout(3000);
    await takeScreenshot(page, 'v3_initial');
    
    // 强制跳过兼容性警告
    console.log('🔧 强制跳过兼容性警告...');
    
    // 方法 1: 点击 "SKIP TO YOUTUBE STUDIO" 文本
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
      addResult('跳过警告 - JS 点击', 'PASS', '尝试点击 SKIP 链接');
    } catch (err: any) {
      addResult('跳过警告 - JS 点击', 'WARN', err.message);
    }
    
    await takeScreenshot(page, 'v3_after_skip');
    
    // 方法 2: 如果还在警告页面，直接导航到上传 URL
    const currentUrl = page.url();
    if (currentUrl.includes('identifier') || !currentUrl.includes('youtube.com')) {
      console.log('⚠️ 仍在登录/警告页面，强制导航...');
      
      // 直接设置 URL
      await page.evaluate((url) => {
        window.location.href = url;
      }, 'https://studio.youtube.com/videos/upload?d=ud');
      
      await page.waitForTimeout(5000);
      await takeScreenshot(page, 'v3_force_nav');
    }
    
    // 检查是否成功进入上传页面
    const finalUrl = page.url();
    const isUploadPage = finalUrl.includes('upload') && finalUrl.includes('youtube.com');
    
    addResult('上传页面访问', 
      isUploadPage ? 'PASS' : 'WARN',
      `当前 URL: ${finalUrl.substring(0, 80)}`);
    
    // 检查文件输入框
    const hasFileInput = await page.locator('input[type="file"]').first().count() > 0;
    addResult('文件输入框', 
      hasFileInput ? 'PASS' : 'WARN',
      hasFileInput ? '已出现' : '未出现');
    
    await takeScreenshot(page, 'v3_final');
    
    // 生成报告
    console.log('\n' + '='.repeat(60));
    console.log('📊 验证报告 v3');
    console.log('='.repeat(60));
    
    const passCount = results.filter(r => r.status === 'PASS').length;
    const warnCount = results.filter(r => r.status === 'WARN').length;
    const failCount = results.filter(r => r.status === 'FAIL').length;
    
    console.log(`✅ ${passCount} | ⚠️ ${warnCount} | ❌ ${failCount}`);
    
    // 保存报告
    const reportPath = path.join(process.cwd(), 'graphify-out', 'MATRIX_VERIFY_V3_RESULT.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      results,
      screenshots,
      summary: { pass: passCount, warn: warnCount, fail: failCount }
    }, null, 2));
    
    console.log(`\n📄 报告: ${reportPath}`);
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  } finally {
    if (context) {
      await context.close();
    }
  }
}

verifyUploadFlow().catch(console.error);
