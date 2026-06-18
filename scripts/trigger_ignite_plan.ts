import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

async function main() {
  console.log('🤖 Starting Automatic YPP Plan Ignition...');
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
  page.setDefaultTimeout(120000); // 2 minutes timeout for E2E closed-loop operations

  try {
    console.log('🎯 Navigating to Ignite Panel V3...');
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    // 1. Ensure Plan Source dropdown is set to "Ask Studio"
    const sourceSelectSelector = '[data-testid="ignite-content-provider-select"]';
    console.log('🔌 Ensuring Plan Source is configured to "Ask Studio"...');
    await page.selectOption(sourceSelectSelector, 'AskStudio');
    await page.waitForTimeout(1000);

    // 2. Ensure Workflow is set to "Legacy Plan"
    const workflowSelectSelector = '[data-testid="ignite-workflow-select"]';
    console.log('⚙️ Ensuring Workflow is configured to "Legacy Plan"...');
    await page.selectOption(workflowSelectSelector, 'legacy');
    await page.waitForTimeout(1000);

    // 3. Locate the GENERATE PLAN button
    const generateBtnSelector = '[data-testid="ignite-generate-btn"]';
    console.log(`🖱️ Locating "GENERATE PLAN" button (${generateBtnSelector})...`);
    await page.waitForSelector(generateBtnSelector, { state: 'visible', timeout: 5000 });

    // Click the button
    console.log('🚀 Ignite! Clicking "GENERATE PLAN" button to trigger E2E Closed-Loop sequence...');
    await page.click(generateBtnSelector);

    // 4. Wait for generation to complete and APV card to render (might take 5-15s)
    console.log('⏳ Waiting for closed-loop generator to register manifest plan in SQLite database...');
    const apvCardSelector = '[data-testid="ignite-apv-card"]';
    await page.waitForSelector(apvCardSelector, { state: 'visible', timeout: 95000 });
    
    // Extract metadata details
    const planId = (await page.innerText('[data-testid="ignite-plan-id"]')).trim();
    const runId = (await page.innerText('[data-testid="ignite-run-id"]')).trim();
    const apv = (await page.innerText('[data-testid="ignite-predicted-apv"]')).trim();
    const signal = (await page.innerText('[data-testid="ignite-signal-level"]')).trim();
    const potential = (await page.innerText('[data-testid="ignite-viral-potential"]')).trim();

    console.log('\n========================================================================');
    console.log('🎉 SUCCESS! PLAN AUTOMATICALLY IGNITED & REGISTERED IN QUEUE');
    console.log('========================================================================');
    console.log(`📡 ${planId}`);
    console.log(`🏃 ${runId}`);
    console.log(`📈 ${apv}`);
    console.log(`⚡ ${signal}`);
    console.log(`🔥 ${potential}`);
    console.log('========================================================================');
    console.log('\n👉 Backend loop (RalphLoop) will now automatically lock this,');
    console.log('   compile widescreen H.264 video, merge TTS voiceover, and upload.');

    // Take screenshot of the ignited state
    const artifactsDir = path.join('C:', 'Users', 'cgb2026', '.gemini', 'antigravity', 'brain', 'fe646540-95f7-45b9-b9f0-d2b268c56191');
    if (!fs.existsSync(artifactsDir)) {
      fs.mkdirSync(artifactsDir, { recursive: true });
    }
    const screenshotPath = path.join(artifactsDir, 'media__plan_ignition.png');
    
    console.log(`\n📸 Capturing visual ignition proof screenshot to: ${screenshotPath}`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log('✅ Screenshot captured successfully.');

  } catch (error: any) {
    console.error(`❌ Plan ignition operation failed: ${error.message}`);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('Fatal Error in Ignition:', err);
  process.exit(1);
});
