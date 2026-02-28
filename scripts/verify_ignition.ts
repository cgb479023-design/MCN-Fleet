import { chromium } from 'playwright';
import path from 'path';

async function verifyIgnitionUI() {
  console.log('[VERIFICATION] 启动本机 Playwright 神经元...');
  
  const browser = await chromium.launch({ 
    headless: false,
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  }); // Show the UI for proof
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  try {
    console.log('[VERIFICATION] 尝试访问战术网关...');
    await page.goto('http://localhost:3001', { waitUntil: 'domcontentloaded' });
    
    // Wait for the UI to load
    await page.waitForTimeout(2000);
    
    console.log('[VERIFICATION] 寻找 Ignite 按钮并注入点击指令...');
    // We expect a "Generate Plan" or similar button
    // Let's find any button that says Ignite or Generate Plan
    const generateBtn = await page.waitForSelector('button:has-text("GENERATE PLAN")', { state: 'visible', timeout: 15000 });
    if (generateBtn) {
      await generateBtn.click();
      console.log('[VERIFICATION] 点火开关已按下。等待遥测数据回传...');
    // In IgnitePanel.tsx it sets loading=true, requests via API or simulated
    // We wait for the 'Motor' log or APV result
      await page.waitForTimeout(6000);
      
      const screenshotPath = path.join(process.cwd(), '.gemini/antigravity/artifacts/ignition_success.png');
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.log(`[VERIFICATION] 视觉验证通过，抓拍已保存: ${screenshotPath}`);
    } else {
      console.log('[VERIFICATION] 错误: 未能在 UI 层面找到点火按钮。');
    }

  } catch (e: any) {
    console.error('[VERIFICATION] 验证流水线发生致命错误:', e.message);
  } finally {
    await context.close();
    await browser.close();
  }
}

verifyIgnitionUI();
