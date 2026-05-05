import { chromium, Browser, Page } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE_URLS = [
  process.env.E2E_BASE_URL ?? 'http://localhost:3001',
  'http://127.0.0.1:3001'
];
const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'e2e-artifacts');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function dumpDiagnostics(page: Page, tag: string) {
  ensureDir(ARTIFACT_DIR);
  const htmlPath = path.join(ARTIFACT_DIR, `${tag}.html`);
  const shotPath = path.join(ARTIFACT_DIR, `${tag}.png`);
  await fs.promises.writeFile(htmlPath, await page.content(), 'utf8');
  await page.screenshot({ path: shotPath, fullPage: true });
  console.log(`[E2E] diagnostics saved: ${htmlPath}`);
  console.log(`[E2E] screenshot saved: ${shotPath}`);
}

async function semanticClickGenerate(page: Page): Promise<void> {
  const candidates: Array<() => Promise<void>> = [
    async () => page.getByRole('button', { name: /generate plan/i }).click({ timeout: 8000 }),
    async () => page.getByRole('button', { name: /ignite/i }).first().click({ timeout: 8000 }),
    async () => page.locator('button').filter({ hasText: /generate|ignite|resuscitation/i }).first().click({ timeout: 8000 })
  ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      await candidates[i]();
      console.log(`[E2E] semantic click strategy ${i + 1} succeeded.`);
      return;
    } catch (err) {
      lastError = err;
      await page.waitForTimeout(700 * (i + 1));
    }
  }

  await dumpDiagnostics(page, 'semantic-click-failed');
  throw new Error(`Failed semantic click: ${String(lastError)}`);
}

async function launchBrowser(): Promise<Browser> {
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  try {
    return await chromium.launch({
      headless: false,
      executablePath: edgePath,
      args: ['--disable-gpu', '--disable-software-rasterizer']
    });
  } catch {
    return await chromium.launch({
      headless: true,
      args: ['--disable-gpu', '--disable-software-rasterizer']
    });
  }
}

async function gotoWithFallback(page: Page): Promise<string> {
  let lastErr: unknown;
  for (const url of BASE_URLS) {
    try {
      console.log(`[E2E] navigating to ${url}`);
      await page.goto(url, { waitUntil: 'commit', timeout: 30000 });
      await page.waitForTimeout(2000);
      return url;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`All base URLs failed: ${String(lastErr)}`);
}

async function run() {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const keepOpen = isKeepOpenEnabled();

  try {
    const usedUrl = await gotoWithFallback(page);
    console.log(`[E2E] opened ${usedUrl}`);

    const landingSignals = [
      page.getByRole('heading', { name: /ai neural engine/i }).first(),
      page.getByRole('button', { name: /generate plan|ignite|fleet|plan/i }).first(),
      page.getByText(/ai neural engine|self-evolving digital lifeform|fire control/i).first()
    ];
    let landingOk = false;
    for (let i = 0; i < landingSignals.length; i++) {
      try {
        await landingSignals[i].waitFor({ timeout: 10000 });
        landingOk = true;
        console.log(`[E2E] landing signal ${i + 1} verified.`);
        break;
      } catch {
        await page.waitForTimeout(500);
      }
    }
    if (!landingOk) {
      await dumpDiagnostics(page, 'landing-signal-failed');
      throw new Error('Landing page signals not detected within timeout.');
    }

    await semanticClickGenerate(page);

    const generateResp = await page.waitForResponse(
      (resp) => resp.url().includes('/api/ypp/generate') && resp.request().method() === 'POST',
      { timeout: 120000 }
    );
    if (!generateResp.ok()) {
      const body = await generateResp.text().catch(() => '');
      throw new Error(`[E2E] /api/ypp/generate failed: HTTP ${generateResp.status()} ${body.slice(0, 400)}`);
    }
    console.log('[E2E] generate API response verified.');

    try {
      await page.getByText(/processing|predicted apv|golden ignition|standard deployment/i).first().waitFor({ timeout: 10000 });
      console.log('[E2E] post-click UI signal verified.');
    } catch {
      console.log('[E2E] post-click UI text signal not observed; API verification used as pass criterion.');
    }

    await dumpDiagnostics(page, 'e2e-success');
    console.log('[E2E] PASS');
  } finally {
    if (keepOpen) {
      console.log('[E2E] E2E_KEEP_OPEN enabled. Close the browser window to exit.');
      if (browser.isConnected()) {
        await new Promise<void>((resolve) => {
          browser.once('disconnected', () => resolve());
        });
      }
      return;
    }
    await context.close();
    await browser.close();
  }
}

run().catch(async (err) => {
  console.error('[E2E] FAIL', err);
  process.exit(1);
});

function isKeepOpenEnabled(): boolean {
  const raw = (process.env.E2E_KEEP_OPEN ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}
