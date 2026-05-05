import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const userDataDir = path.join(process.cwd(), '.playwright-userData', 'askstudio');

async function main() {
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  console.log('========================================');
  console.log('AskStudio Manual Login Bootstrap');
  console.log(`Profile: ${userDataDir}`);
  console.log('Target: https://studio.youtube.com/');
  console.log('========================================');
  console.log('1. Complete Google login in the opened browser.');
  console.log('2. Confirm YouTube Studio loads without redirecting to accounts.google.com.');
  console.log('3. Close the browser window to persist the session.');

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1366, height: 900 },
    executablePath: fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
      ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
      : undefined,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });

  console.log('Browser opened. Waiting for you to finish login and close it...');

  await new Promise<void>((resolve) => {
    context.on('close', () => resolve());
  });

  console.log('AskStudio profile closed. Session should now be persisted.');
}

main().catch((error) => {
  console.error(`AskStudio login bootstrap failed: ${error.message}`);
  process.exit(1);
});
