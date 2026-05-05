import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const userDataDir = path.join(process.cwd(), '.playwright-userData', 'askstudio');
const artifactDir = path.join(process.cwd(), '.runtime', 'askstudio-surface');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function snapshot(page: any, label: string) {
  ensureDir(artifactDir);
  const stamp = `${Date.now()}_${label}`;
  const png = path.join(artifactDir, `${stamp}.png`);
  const txt = path.join(artifactDir, `${stamp}.txt`);
  const json = path.join(artifactDir, `${stamp}.json`);

  await page.screenshot({ path: png, fullPage: true });

  const payload = await page.evaluate(() => {
    const bodyText = document.body?.innerText?.slice(0, 5000) || '';
    const dialogs = Array.from(document.querySelectorAll('ytcp-dialog,tp-yt-paper-dialog,[role="dialog"]')).map((el) => ({
      tag: el.tagName,
      text: (el.textContent || '').trim().slice(0, 500),
    }));
    const headerChildren = Array.from(document.querySelectorAll('.ytcpAppHeaderIconsSection > *')).map((el) => {
      const rect = (el as HTMLElement).getBoundingClientRect();
      return {
        tag: el.tagName,
        className: (el as HTMLElement).className || '',
        aria: el.getAttribute('aria-label') || '',
        text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      };
    });

    return {
      url: location.href,
      title: document.title,
      bodyText,
      dialogs,
      headerChildren,
    };
  });

  fs.writeFileSync(txt, payload.bodyText, 'utf8');
  fs.writeFileSync(json, JSON.stringify(payload, null, 2), 'utf8');

  console.log(`SNAPSHOT: ${png}`);
  console.log(`TEXT: ${txt}`);
  console.log(`JSON: ${json}`);
}

async function main() {
  ensureDir(artifactDir);

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1440, height: 960 },
    executablePath: fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
      ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
      : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(5000);

    console.log('AskStudio surface diagnostic started.');
    console.log('A headed browser is open. Please watch whether any AI panel opens.');

    await snapshot(page, 'initial');

    const closeBtn = page.getByRole('button', { name: /close/i }).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      console.log('Attempting to dismiss visible Close dialog...');
      await closeBtn.click().catch(() => {});
      await page.waitForTimeout(2000);
      await snapshot(page, 'after_close_attempt');
    }

    console.log('Attempting to click ytcp-sam-chat host via DOM...');
    await page.evaluate(() => {
      const host = document.querySelector('ytcp-sam-chat') as HTMLElement | null;
      host?.click();
    }).catch(() => {});
    await page.waitForTimeout(3000);
    await snapshot(page, 'after_sam_host_click');

    console.log('Attempting coordinate click near AI/header icon gap...');
    await page.mouse.click(1022, 32).catch(() => {});
    await page.waitForTimeout(3000);
    await snapshot(page, 'after_coordinate_click');

    console.log('Pausing for manual inspection. Close the browser window when done.');
    await new Promise<void>((resolve) => context.on('close', () => resolve()));
  } finally {
    try {
      await context.close();
    } catch {
      // ignore
    }
  }
}

main().catch((error) => {
  console.error(`AskStudio surface diagnostic failed: ${error.message}`);
  process.exit(1);
});
