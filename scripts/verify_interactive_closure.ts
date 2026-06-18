import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

async function main() {
  console.log('🤖 Starting Interactive Loop Verification...');
  const url = 'http://127.0.0.1:3001';
  console.log(`🌐 Connecting to local dashboard at: ${url}`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  try {
    console.log('🎯 Navigating to Ignite Panel V3...');
    await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
    await page.waitForTimeout(3000);

    // Verify Ignite Panel V3 is loaded
    const titleText = await page.innerText('h1');
    console.log(`📡 Dashboard loaded! Header text: "${titleText.trim()}"`);

    // Locate the LOAD FROM PLAN button
    const loadBtnSelector = '[data-testid="load-title-btn"]';
    console.log(`🖱️ Locating "LOAD FROM PLAN" button (${loadBtnSelector})...`);
    await page.waitForSelector(loadBtnSelector, { state: 'visible', timeout: 5000 });
    
    // Click the button
    console.log('👆 Clicking the "LOAD FROM PLAN" button to sync the preloaded Ask Studio plan...');
    await page.click(loadBtnSelector);
    await page.waitForTimeout(2000);

    // Extract the title input value to verify it loaded correctly
    const inputSelector = 'input[placeholder="Enter title here..."]';
    const loadedTitle = await page.inputValue(inputSelector);
    console.log(`\n🎉 SUCCESS! Loaded Title from Plan: "${loadedTitle}"`);

    // Extract the calculated CTR grade
    const gradeSelector = '[data-testid="title-grade-display"]';
    const grade = await page.innerText(gradeSelector);
    console.log(`🔥 Real-Time Algorithmic CTR Grade: "${grade}"`);

    // Take screenshot to save in artifacts folder
    const artifactsDir = path.join('C:', 'Users', 'cgb2026', '.gemini', 'antigravity', 'brain', 'fe646540-95f7-45b9-b9f0-d2b268c56191');
    if (!fs.existsSync(artifactsDir)) {
      fs.mkdirSync(artifactsDir, { recursive: true });
    }
    const screenshotPath = path.join(artifactsDir, 'media__closure_verification.png');
    
    console.log(`\n📸 Capturing visual proof screenshot to: ${screenshotPath}`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log('✅ Screenshot captured successfully.');

  } catch (error: any) {
    console.error(`❌ Visual verification failed: ${error.message}`);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('Fatal Error in Verification:', err);
  process.exit(1);
});
