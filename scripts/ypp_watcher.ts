import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const PROFILE_DIR = path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI');
const RUNTIME_DIR = path.join(process.cwd(), '.runtime');
const COOKIES_PATH = path.join(process.cwd(), '.playwright-fleet', 'cookies_karen_ai.json');
const CHROMIUM_EXECUTABLE_PATH = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

async function getPlaywrightProxy(): Promise<{ server: string } | undefined> {
  const clashConfigPath = path.join(process.cwd(), 'config', 'clash.json');
  if (fs.existsSync(clashConfigPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(clashConfigPath, 'utf-8'));
      const port = cfg.mixedPort || 7890;
      return { server: `http://127.0.0.1:${port}` };
    } catch {}
  }
  return { server: 'http://127.0.0.1:7897' };
}

async function main() {
  console.log('=== MCN Fleet: YPP Studio Watcher ===');
  if (!fs.existsSync(RUNTIME_DIR)) {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  }

  // Clean lock files
  const lockFiles = ['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', 'lock', '.parentlock'];
  for (const lf of lockFiles) {
    const lockPath = path.join(PROFILE_DIR, lf);
    try { fs.rmSync(lockPath, { recursive: true, force: true }); } catch {}
  }

  const proxy = await getPlaywrightProxy();
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-crash-reporter',
    '--disable-crashpad',
    '--disable-blink-features=AutomationControlled',
    '--disable-gpu',
    '--disable-software-rasterizer',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox'
  ];

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: true,
    executablePath: CHROMIUM_EXECUTABLE_PATH || undefined,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    args,
    proxy
  });

  // Inject cookies if available
  if (fs.existsSync(COOKIES_PATH)) {
    try {
      const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf-8'));
      await context.addCookies(cookies);
      console.log('🍪 Session cookies injected successfully.');
    } catch (err: any) {
      console.warn(`⚠️ Cookie injection failed: ${err.message}`);
    }
  }

  const page = await context.newPage();
  try {
    console.log('🌐 Navigating to YouTube Studio Monetization page...');
    // Direct link to the monetization page
    await page.goto('https://studio.youtube.com/channel/UCaVJw-mQc51X8WWssI1vjbg/monetization', {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });

    console.log('⏳ Waiting for page elements to settle...');
    await page.waitForTimeout(10000);

    const currentUrl = page.url();
    console.log(`Current URL: ${currentUrl}`);

    const bodyText = await page.evaluate(() => document.body?.innerText || '');
    const isLoginWall = /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl) || 
                        /email or phone|password|邮箱或电话号码/i.test(bodyText);

    if (isLoginWall) {
      console.error('❌ ERROR: YouTube Studio session has expired (hit Login Wall).');
      await page.screenshot({ path: path.join(RUNTIME_DIR, 'ypp_login_wall.png'), fullPage: true });
      process.exitCode = 1;
      return;
    }

    // Capture screenshot of YPP metrics page
    const screenshotPath = path.join(RUNTIME_DIR, 'ypp_studio_status.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log(`📸 Screenshot captured and saved to: ${screenshotPath}`);

    // Parse values from text crossing shadow boundaries (iterative DFS to bypass TS __name compilation error)
    const textSnapshot = await page.evaluate(() => {
      const stack: Node[] = [document.body];
      const accumulator: string[] = [];
      
      while (stack.length > 0) {
        const node = stack.pop();
        if (!node) continue;
        
        if (node.nodeType === Node.TEXT_NODE) {
          const content = node.nodeValue?.trim();
          if (content) {
            accumulator.push(content);
          }
        }
        
        // Push standard children to stack
        const children = node.childNodes;
        for (let i = children.length - 1; i >= 0; i--) {
          stack.push(children[i]);
        }
        
        // Push shadow root children to stack
        if (node instanceof HTMLElement && node.shadowRoot) {
          const shadowChildren = node.shadowRoot.childNodes;
          for (let i = shadowChildren.length - 1; i >= 0; i--) {
            stack.push(shadowChildren[i]);
          }
        }
      }
      
      return accumulator.reverse().join(' ');
    });

    // Write text dump for debugging
    fs.writeFileSync(path.join(RUNTIME_DIR, 'ypp_text_dump.txt'), textSnapshot, 'utf-8');

    // Extract Subscribers
    let subscribers = 0;
    const subMatch = textSnapshot.match(/(\d{3,})\s*subscribers/i) || textSnapshot.match(/(\d{3,})\s*个订阅者/i);
    if (subMatch) {
      subscribers = parseInt(subMatch[1]);
    }

    // Extract Watch Hours
    let watchHours = 0;
    const hoursMatch = textSnapshot.match(/(\d[\d,]*)\s*valid public watch hours/i) || 
                       textSnapshot.match(/(\d[\d,]*)\s*个有效公开播放小时/i) ||
                       textSnapshot.match(/(\d[\d,]*)\s*valid public watch/i);
    if (hoursMatch) {
      watchHours = parseInt(hoursMatch[1].replace(/,/g, ''));
    }

    // Extract Shorts Views
    let shortsViews = '';
    const viewsMatch = textSnapshot.match(/(\d[\d,]*\s*[MKmk]?)\s*valid public Shorts views/i) || 
                       textSnapshot.match(/(\d[\d,]*\s*[MKmk]?)\s*次有效公开 Shorts 播放量/i);
    if (viewsMatch) {
      shortsViews = viewsMatch[1];
    }

    console.log('\n--- Parsed YPP Progress ---');
    console.log(`Subscribers: ${subscribers} / 500`);
    console.log(`Watch Hours: ${watchHours} / 3000`);
    console.log(`Shorts Views: ${shortsViews}`);
    console.log('---------------------------');

    const result = {
      timestamp: new Date().toISOString(),
      subscribers,
      watchHours,
      shortsViews,
      readyForYpp: subscribers >= 500 && watchHours >= 3000,
      hoursRemaining: Math.max(0, 3000 - watchHours)
    };

    fs.writeFileSync(path.join(RUNTIME_DIR, 'ypp_status.json'), JSON.stringify(result, null, 2), 'utf-8');
    console.log('📊 YPP stats JSON exported successfully.');

  } catch (error: any) {
    console.error('❌ Exception during YPP check:', error.message);
    process.exitCode = 1;
  } finally {
    await context.close().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
