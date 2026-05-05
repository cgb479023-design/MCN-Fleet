/**
 * MatrixUploader 浏览器启动验证
 * 测试浏览器能否正常启动并访问 YouTube Studio
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function verifyBrowserLaunch() {
  console.log('🚀 开始浏览器启动验证...\n');
  
  const screenshots: string[] = [];
  const results: { step: string; status: string; details: string }[] = [];
  
  function addResult(step: string, status: string, details: string) {
    results.push({ step, status, details });
    const icon = status === 'PASS' ? '✅' : status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${step}: ${details}`);
  }
  
  let browser: any = null;
  let context: any = null;
  let page: any = null;
  
  try {
    // 1. 查找可用的浏览器路径
    const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const chromePaths = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ];
    
    let executablePath = edgePath;
    if (!fs.existsSync(edgePath)) {
      for (const p of chromePaths) {
        if (fs.existsSync(p)) {
          executablePath = p;
          break;
        }
      }
    }
    
    addResult('浏览器可执行文件', 
      fs.existsSync(executablePath) ? 'PASS' : 'FAIL',
      `路径: ${executablePath}`);
    
    if (!fs.existsSync(executablePath)) {
      throw new Error('未找到可用的浏览器');
    }
    
    // 2. 启动浏览器
    console.log('\n📱 启动浏览器...');
    browser = await chromium.launch({
      headless: false, // 显示窗口方便观察
      executablePath: executablePath,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-setuid-sandbox'
      ]
    });
    
    addResult('浏览器进程启动', 'PASS', 'Chromium launch 成功');
    
    // 3. 创建上下文
    context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai'
    });
    
    addResult('浏览器上下文创建', 'PASS', '视口: 1920x1080, 语言: zh-CN');
    
    // 4. 创建页面
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    
    addResult('新页面创建', 'PASS', 'Page 实例化成功');
    
    // 5. 导航到 YouTube Studio
    console.log('\n🌐 测试 YouTube Studio 访问...');
    await page.goto('https://studio.youtube.com/', { 
      waitUntil: 'domcontentloaded',
      timeout: 30000 
    });
    
    // 等待页面加载
    await page.waitForTimeout(3000);
    
    const currentUrl = page.url();
    addResult('YouTube Studio 导航', 
      currentUrl.includes('youtube.com') ? 'PASS' : 'WARN',
      `当前 URL: ${currentUrl.substring(0, 80)}...`);
    
    // 6. 截图
    const screenshotPath = path.join(process.cwd(), 'matrix_verify_youtube_access.png');
    await page.screenshot({ path: screenshotPath, fullPage: false });
    screenshots.push(screenshotPath);
    addResult('截图保存', 'PASS', `路径: ${screenshotPath}`);
    
    // 7. 检查登录状态
    console.log('\n🔐 检查登录状态...');
    const pageTitle = await page.title();
    const isLoginPage = currentUrl.includes('login') || pageTitle.toLowerCase().includes('login');
    
    if (isLoginPage) {
      addResult('YouTube 登录状态', 'WARN', '未登录，显示登录页面');
      console.log('\n⚠️  检测到未登录状态！');
      console.log('📋 下一步操作:');
      console.log('   1. 请在打开的浏览器中手动登录 YouTube');
      console.log('   2. 登录后关闭浏览器窗口');
      console.log('   3. 我会保存 cookies 供后续自动使用');
      
      // 等待用户手动登录（最多等待 120 秒）
      console.log('\n⏳ 等待手动登录（120 秒超时）...');
      console.log('   提示: 登录后关闭浏览器窗口即可继续');
      
      let waited = 0;
      const maxWait = 120000; // 120 秒
      const checkInterval = 3000;
      
      while (waited < maxWait) {
        await page.waitForTimeout(checkInterval);
        waited += checkInterval;
        
        // 检查是否已登录（URL 变化）
        const newUrl = page.url();
        if (!newUrl.includes('login') && newUrl.includes('youtube.com')) {
          addResult('手动登录完成', 'PASS', `检测到已登录，当前 URL: ${newUrl.substring(0, 60)}`);
          
          // 提取频道信息
          const channelId = await page.evaluate(() => {
            const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
            return match ? match[1] : null;
          });
          
          if (channelId) {
            addResult('频道 ID 提取', 'PASS', `Channel ID: ${channelId}`);
          } else {
            addResult('频道 ID 提取', 'WARN', '未能提取 Channel ID');
          }
          
          // 保存 cookies
          const cookies = await context.cookies();
          const cookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
          fs.mkdirSync(path.dirname(cookiesPath), { recursive: true });
          fs.writeFileSync(cookiesPath, JSON.stringify(cookies, null, 2));
          addResult('Cookies 保存', 'PASS', `保存了 ${cookies.length} 个 cookies`);
          
          break;
        }
        
        process.stdout.write(`\r   已等待 ${waited / 1000} 秒...`);
      }
      
      if (waited >= maxWait) {
        addResult('手动登录超时', 'WARN', '120 秒后仍未检测到登录');
      }
    } else {
      addResult('YouTube 登录状态', 'PASS', '已登录状态');
      
      // 提取频道信息
      const channelId = await page.evaluate(() => {
        const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
        return match ? match[1] : null;
      });
      
      if (channelId) {
        addResult('频道 ID 提取', 'PASS', `Channel ID: ${channelId}`);
      }
      
      // 保存 cookies
      const cookies = await context.cookies();
      const cookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
      fs.mkdirSync(path.dirname(cookiesPath), { recursive: true });
      fs.writeFileSync(cookiesPath, JSON.stringify(cookies, null, 2));
      addResult('Cookies 保存', 'PASS', `保存了 ${cookies.length} 个 cookies`);
    }
    
    // 8. 测试页面元素检测
    console.log('\n🔍 测试页面元素检测能力...');
    const hasCreateButton = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons.some(b => b.textContent?.toLowerCase().includes('create'));
    });
    
    addResult('页面元素检测', hasCreateButton ? 'PASS' : 'WARN', 
      hasCreateButton ? '找到 Create 按钮' : '未找到 Create 按钮');
    
    // 最终截图
    const finalScreenshot = path.join(process.cwd(), 'matrix_verify_final.png');
    await page.screenshot({ path: finalScreenshot, fullPage: false });
    screenshots.push(finalScreenshot);
    addResult('最终截图', 'PASS', `路径: ${finalScreenshot}`);
    
  } catch (error: any) {
    addResult('浏览器验证', 'FAIL', error.message);
    console.error('\n❌ 验证过程出错:', error);
  } finally {
    // 清理
    if (browser) {
      console.log('\n🧹 关闭浏览器...');
      await browser.close();
    }
  }
  
  // 生成报告
  console.log('\n' + '='.repeat(60));
  console.log('📊 浏览器启动验证报告');
  console.log('='.repeat(60));
  
  const passCount = results.filter(r => r.status === 'PASS').length;
  const warnCount = results.filter(r => r.status === 'WARN').length;
  const failCount = results.filter(r => r.status === 'FAIL').length;
  
  console.log(`✅ 通过: ${passCount}`);
  console.log(`⚠️  警告: ${warnCount}`);
  console.log(`❌ 失败: ${failCount}`);
  console.log('');
  
  if (screenshots.length > 0) {
    console.log('📸 截图文件:');
    screenshots.forEach(s => console.log(`  - ${s}`));
    console.log('');
  }
  
  if (failCount === 0) {
    console.log('🎉 浏览器启动验证通过！');
    console.log('\n下一步可以进行:');
    console.log('  1. 完整上传流程测试');
    console.log('  2. 自愈机制测试');
    console.log('  3. 语义化操作测试');
  } else {
    console.log('❌ 存在失败项，请检查后重试');
  }
  
  // 保存 JSON 报告
  const reportPath = path.join(process.cwd(), 'graphify-out', 'MATRIX_BROWSER_LAUNCH_RESULT.json');
  fs.writeFileSync(reportPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    results,
    screenshots,
    summary: { pass: passCount, warn: warnCount, fail: failCount }
  }, null, 2));
  
  console.log(`\n📄 详细报告: ${reportPath}`);
}

verifyBrowserLaunch().catch(console.error);
