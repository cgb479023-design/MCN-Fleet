import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';

type ProfileCheckResult = {
  name: string;
  userDataDir: string;
  browserEngine: string;
  status: 'AUTHORIZED' | 'UNAUTHORIZED';
  currentUrl: string;
  title: string;
  screenshotPath: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'strict-real-preflight');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function verifyProfile(name: string, userDataDir: string): Promise<ProfileCheckResult> {
  const { context, browserEngine } = await launchProfileContext(userDataDir);

  try {
    const page = await context.newPage();
    await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });

    const currentUrl = page.url();
    const title = await page.title();
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
    const unauthorized =
      /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl) ||
      /继续使用 YouTube|邮箱或电话号码|email or phone|password/i.test(bodyText);

    const screenshotPath = path.join(ARTIFACT_DIR, `${name}_${stamp()}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });

    return {
      name,
      userDataDir,
      browserEngine,
      status: unauthorized ? 'UNAUTHORIZED' : 'AUTHORIZED',
      currentUrl,
      title,
      screenshotPath
    };
  } finally {
    await context.close();
  }
}

async function launchProfileContext(userDataDir: string) {
  const args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-crash-reporter', '--disable-crashpad'];
  if (fs.existsSync(EDGE_PATH)) {
    try {
      return {
        browserEngine: 'msedge',
        context: await chromium.launchPersistentContext(userDataDir, {
          headless: true,
          executablePath: EDGE_PATH,
          args
        })
      };
    } catch (error: any) {
      const message = String(error?.message || error).split('\n')[0];
      console.warn(`[STRICT-PREFLIGHT] Edge launch failed for ${userDataDir}; retrying bundled Chromium. ${message}`);
    }
  }

  return {
    browserEngine: 'playwright-chromium',
    context: await chromium.launchPersistentContext(userDataDir, {
      headless: true,
      args
    })
  };
}

async function main() {
  ensureDir(ARTIFACT_DIR);

  const results = await Promise.all([
    verifyProfile('askstudio', path.join(process.cwd(), '.playwright-userData', 'askstudio')),
    verifyProfile('karen_upload', path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI'))
  ]);

  const report = {
    generatedAt: new Date().toISOString(),
    strictReady: results.every((result) => result.status === 'AUTHORIZED'),
    results
  };

  const reportPath = path.join(ARTIFACT_DIR, `strict_real_profiles_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  for (const result of results) {
    console.log(`[STRICT-PREFLIGHT] ${result.name}: ${result.status} ${result.currentUrl}`);
  }
  console.log(`[STRICT-PREFLIGHT] report=${reportPath}`);

  if (!report.strictReady) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(`[STRICT-PREFLIGHT] failed: ${error.message}`);
  process.exit(1);
});
