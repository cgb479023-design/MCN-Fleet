import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const userDataDir = path.join(process.cwd(), '.playwright-userData', 'askstudio');

async function main() {
  console.log('Starting AskStudio auth verification...');
  console.log(`Profile: ${userDataDir}`);

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    executablePath: fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
      ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
      : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });

    const url = page.url();
    const title = await page.title();
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
    const unauthorized =
      /accounts\.google\.com|signin|ServiceLogin/i.test(url) ||
      /继续使用 YouTube|邮箱或电话号码|email or phone|password/i.test(bodyText);

    console.log(`Current URL: ${url}`);
    console.log(`Page Title: ${title}`);

    if (unauthorized) {
      console.log('STATUS: UNAUTHORIZED');
      await page.screenshot({ path: 'askstudio_auth_failed.png', fullPage: true });
      process.exitCode = 2;
      return;
    }

    console.log('STATUS: AUTHORIZED');
  } finally {
    await context.close();
  }
}

main().catch((error) => {
  console.error(`AskStudio auth verification failed: ${error.message}`);
  process.exit(1);
});
