import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const userDataDir = path.join(process.cwd(), '.playwright-userData', 'askstudio');
const cookiesOutput = path.join(process.cwd(), '.playwright-fleet', 'cookies_askstudio.json');

async function main() {
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  const cookiesDir = path.dirname(cookiesOutput);
  if (!fs.existsSync(cookiesDir)) {
    fs.mkdirSync(cookiesDir, { recursive: true });
  }

  // Proactively clean lock files to prevent startup crash
  const lockFiles = ['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', 'lock', '.parentlock'];
  for (const lf of lockFiles) {
    const lockPath = path.join(userDataDir, lf);
    try { fs.rmSync(lockPath, { recursive: true, force: true }); } catch {}
  }

  console.log('========================================');
  console.log('AskStudio Manual Login Bootstrap');
  console.log(`Profile: ${userDataDir}`);
  console.log('Target: https://studio.youtube.com/');
  console.log(`Cookies: ${cookiesOutput}`);
  console.log('========================================');
  console.log('1. Complete Google login in the opened browser.');
  console.log('2. Confirm YouTube Studio loads without redirecting to accounts.google.com.');
  console.log('3. Keep the Studio tab open until the script confirms cookies were saved.');

  const clashConfigPath = path.join(process.cwd(), 'config', 'clash.json');
  let proxy: { server: string } | undefined;
  if (fs.existsSync(clashConfigPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(clashConfigPath, 'utf-8'));
      const tunMode = cfg?.tunMode !== undefined ? Boolean(cfg.tunMode) : true;
      if (!tunMode) {
        const port = cfg?.mixedPort || 7890;
        proxy = { server: `http://127.0.0.1:${port}` };
      }
    } catch {}
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1366, height: 900 },
    executablePath: undefined,
    proxy,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });

  console.log('⏳ Waiting for you to complete login...');
  const maxWaitMs = 10 * 60 * 1000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    await page.waitForTimeout(5000);
    const currentUrl = page.url();
    const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    const onLoginPage =
      /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl)
      || /email or phone|password|use your google account|sign in|邮箱或电话号码/i.test(bodyText);

    if (onLoginPage) {
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      console.log(`   [${elapsed}s] Still on login page... (${currentUrl.slice(0, 80)})`);
      continue;
    }

    const onStudio = /studio\.youtube\.com/i.test(currentUrl) && !/signin|accounts\.google\.com/i.test(currentUrl);
    if (onStudio) {
      console.log('✅ YouTube Studio detected! Saving cookies...');
      const cookies = await context.cookies();
      const ytCookies = cookies.filter(c =>
        c.domain.includes('youtube.com')
        || c.domain.includes('google.com')
        || c.domain.includes('.google.com')
      );
      fs.writeFileSync(cookiesOutput, JSON.stringify(ytCookies, null, 2), 'utf-8');
      console.log(`✅ Saved ${ytCookies.length} cookies to ${cookiesOutput}`);
      await page.waitForTimeout(1000);
      await context.close();
      console.log('🎉 AskStudio login complete.');
      return;
    }

    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    console.log(`   [${elapsed}s] Current URL: ${currentUrl.slice(0, 80)}`);
  }

  console.log('❌ Timed out waiting for YouTube Studio login (10 minutes).');
  await context.close();
  process.exit(1);
}

main().catch((error) => {
  console.error(`AskStudio login bootstrap failed: ${error.message}`);
  process.exit(1);
});
