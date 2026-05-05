import { chromium, Browser, Page, ConsoleMessage } from 'playwright';

interface TestResult {
  view: string;
  elementsFound: string[];
  errors: string[];
  screenshotPath?: string;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function captureConsoleErrors(page: Page, errors: string[]): Promise<void> {
  page.on('console', (msg: ConsoleMessage) => {
    if (msg.type() === 'error') {
      errors.push(`[CONSOLE ERROR] ${msg.text()}`);
    }
  });
  
  page.on('pageerror', (err: Error) => {
    errors.push(`[PAGE ERROR] ${err.message}`);
  });
}

async function verifyIgnitePanel(page: Page): Promise<TestResult> {
  const elementsFound: string[] = [];
  const errors: string[] = [];
  
  try {
    const heading = await page.locator('text=AI Neural Engine V7.0').first();
    if (await heading.isVisible({ timeout: 5000 })) {
      elementsFound.push('AI Neural Engine V7.0 heading');
    }
  } catch (e) {
    errors.push('Could not find AI Neural Engine V7.0 heading');
  }
  
  try {
    const generateBtn = await page.locator('button:has-text("[GENERATE PLAN]")').first();
    if (await generateBtn.isVisible({ timeout: 5000 })) {
      elementsFound.push('[GENERATE PLAN] button');
    }
  } catch (e) {
    errors.push('Could not find [GENERATE PLAN] button');
  }
  
  try {
    const coreStatus = await page.locator('text=CORE STATUS').first();
    if (await coreStatus.isVisible({ timeout: 3000 })) {
      elementsFound.push('CORE STATUS indicator');
    }
  } catch (e) {
    // Optional element
  }
  
  const screenshotPath = `test-screenshot-ignite-${Date.now()}.png`;
  await page.screenshot({ path: screenshotPath, fullPage: true });
  
  return {
    view: 'IgnitePanel',
    elementsFound,
    errors,
    screenshotPath
  };
}

async function verifyFleetDashboard(page: Page): Promise<TestResult> {
  const elementsFound: string[] = [];
  const errors: string[] = [];
  
  try {
    const heading = await page.locator('text=MCN Fleet Command').first();
    if (await heading.isVisible({ timeout: 5000 })) {
      elementsFound.push('MCN Fleet Command heading');
    }
  } catch (e) {
    errors.push('Could not find MCN Fleet Command heading');
  }
  
  try {
    const fleetStatus = await page.locator('text=Fleet Status').first();
    if (await fleetStatus.isVisible({ timeout: 3000 })) {
      elementsFound.push('Fleet Status panel');
    }
  } catch (e) {
    // Optional element
  }
  
  const screenshotPath = `test-screenshot-fleet-${Date.now()}.png`;
  await page.screenshot({ path: screenshotPath, fullPage: true });
  
  return {
    view: 'FleetDashboard',
    elementsFound,
    errors,
    screenshotPath
  };
}

async function verifyPublishPlan(page: Page): Promise<TestResult> {
  const elementsFound: string[] = [];
  const errors: string[] = [];
  
  try {
    const heading = await page.locator('text=Ask Studio Plan').first();
    if (await heading.isVisible({ timeout: 5000 })) {
      elementsFound.push('Ask Studio Plan heading');
    }
  } catch (e) {
    errors.push('Could not find Ask Studio Plan heading');
  }
  
  try {
    const missionQueue = await page.locator('text=Mission Queue').first();
    if (await missionQueue.isVisible({ timeout: 3000 })) {
      elementsFound.push('Mission Queue panel');
    }
  } catch (e) {
    // Optional element
  }
  
  const screenshotPath = `test-screenshot-plan-${Date.now()}.png`;
  await page.screenshot({ path: screenshotPath, fullPage: true });
  
  return {
    view: 'PublishPlan',
    elementsFound,
    errors,
    screenshotPath
  };
}

async function runTests(): Promise<void> {
  console.log('===========================================');
  console.log('MCN Fleet GUI Test - Playwright');
  console.log('===========================================\n');
  
  let browser: Browser | null = null;
  const results: TestResult[] = [];
  const pageErrors: string[] = [];
  
  try {
    console.log('Launching Chromium browser...');
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 }
    });
    
    const page = await context.newPage();
    await captureConsoleErrors(page, pageErrors);
    
    console.log('Navigating to http://localhost:3001...');
    await page.goto('http://localhost:3001', { waitUntil: 'networkidle', timeout: 30000 });
    
    console.log('Page loaded. Waiting for initial render...\n');
    await sleep(2000);
    
    console.log('=== Step 1: Verify Navigation Buttons ===');
    const navButtons = ['Ignite', 'Fleet', 'Plan'];
    for (const btnText of navButtons) {
      try {
        const btn = await page.locator(`nav button:has-text("${btnText}")`).first();
        if (await btn.isVisible({ timeout: 5000 })) {
          console.log(`  ✓ "${btnText}" button found`);
        }
      } catch (e) {
        console.log(`  ✗ "${btnText}" button NOT found`);
      }
    }
    console.log('');
    
    console.log('=== Step 2: Verify IgnitePanel (Default View) ===');
    const igniteResult = await verifyIgnitePanel(page);
    results.push(igniteResult);
    console.log(`  Elements found: ${igniteResult.elementsFound.join(', ')}`);
    if (igniteResult.errors.length > 0) {
      console.log(`  Errors: ${igniteResult.errors.join(', ')}`);
    }
    console.log(`  Screenshot: ${igniteResult.screenshotPath}\n`);
    
    console.log('=== Step 3: Navigate to Fleet Dashboard ===');
    try {
      const fleetBtn = await page.locator('nav button:has-text("Fleet")').first();
      await fleetBtn.click();
      await sleep(1500);
      const fleetResult = await verifyFleetDashboard(page);
      results.push(fleetResult);
      console.log(`  Elements found: ${fleetResult.elementsFound.join(', ')}`);
      if (fleetResult.errors.length > 0) {
        console.log(`  Errors: ${fleetResult.errors.join(', ')}`);
      }
      console.log(`  Screenshot: ${fleetResult.screenshotPath}\n`);
    } catch (e: any) {
      console.log(`  ✗ Failed to navigate to Fleet: ${e.message}\n`);
    }
    
    console.log('=== Step 4: Navigate to Publish Plan ===');
    try {
      const planBtn = await page.locator('nav button:has-text("Plan")').first();
      await planBtn.click();
      await sleep(1500);
      const planResult = await verifyPublishPlan(page);
      results.push(planResult);
      console.log(`  Elements found: ${planResult.elementsFound.join(', ')}`);
      if (planResult.errors.length > 0) {
        console.log(`  Errors: ${planResult.errors.join(', ')}`);
      }
      console.log(`  Screenshot: ${planResult.screenshotPath}\n`);
    } catch (e: any) {
      console.log(`  ✗ Failed to navigate to Plan: ${e.message}\n`);
    }
    
    console.log('===========================================');
    console.log('TEST SUMMARY');
    console.log('===========================================');
    
    for (const result of results) {
      console.log(`\n${result.view}:`);
      console.log(`  Found: ${result.elementsFound.length} elements`);
      if (result.elementsFound.length > 0) {
        result.elementsFound.forEach(el => console.log(`    - ${el}`));
      }
      if (result.errors.length > 0) {
        console.log(`  Errors (${result.errors.length}):`);
        result.errors.forEach(err => console.log(`    - ${err}`));
      }
      console.log(`  Screenshot: ${result.screenshotPath}`);
    }
    
    if (pageErrors.length > 0) {
      console.log('\n=== Page Console Errors ===');
      pageErrors.forEach(err => console.log(`  ${err}`));
    }
    
    console.log('\n===========================================');
    console.log('TEST COMPLETE');
    console.log('===========================================');
    
  } catch (e: any) {
    console.error(`\n❌ Test failed with error: ${e.message}`);
    if (pageErrors.length > 0) {
      console.log('\nConsole errors captured:');
      pageErrors.forEach(err => console.log(`  ${err}`));
    }
    process.exit(1);
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

runTests().catch(console.error);
