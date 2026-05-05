import fs from 'fs';
import path from 'path';
import { chromium, type BrowserContext } from 'playwright';

type ProfileStatus = 'AUTHORIZED' | 'UNAUTHORIZED' | 'ERROR';

interface ProfileCheck {
  name: string;
  userDataDir: string;
}

interface ProfileCheckResult extends ProfileCheck {
  status: ProfileStatus;
  currentUrl: string;
  title: string;
  screenshotPath: string;
  errorMessage?: string;
  browserEngine?: string;
  checkedAt: string;
}

interface StrictRealAuthReport {
  generatedAt: string;
  strictReady: boolean;
  totalProfiles: number;
  authorizedCount: number;
  unauthorizedCount: number;
  errorCount: number;
  results: ProfileCheckResult[];
}

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'strict-real-preflight');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const YOUTUBE_STUDIO_URL = 'https://studio.youtube.com/';

const PROFILES_TO_CHECK: ProfileCheck[] = [
  { name: 'AskStudio', userDataDir: path.join(process.cwd(), '.playwright-userData', 'askstudio') },
  { name: 'KAREN_AI', userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI') },
];

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function isUnauthorizedUrl(url: string, bodyText: string): boolean {
  return /accounts\\.google\\.com|signin|ServiceLogin|login/i.test(url)
    || /email or phone|password|邮箱或电话号码|继续使用 YouTube/i.test(bodyText);
}

async function launchProfileContext(userDataDir: string): Promise<{ context: BrowserContext; browserEngine: string }> {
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
      const message = String(error?.message || error).split('\\n')[0];
      console.warn(`[STRICT-AUTH] Edge launch failed for ${userDataDir}; retrying bundled Chromium. ${message}`);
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

async function verifyProfile(profile: ProfileCheck): Promise<ProfileCheckResult> {
  const screenshotPath = path.join(ARTIFACT_DIR, `strict_${profile.name}_${stamp()}.png`);

  if (!fs.existsSync(profile.userDataDir)) {
    const errorMsg = `Profile directory does not exist: ${profile.userDataDir}`;
    console.error(`[STRICT-AUTH] ${profile.name}: ERROR - ${errorMsg}`);
    return {
      ...profile,
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      screenshotPath,
      errorMessage: errorMsg,
      checkedAt: new Date().toISOString(),
    };
  }

  try {
    const { context, browserEngine } = await launchProfileContext(profile.userDataDir);
    const page = await context.newPage();
    await page.goto(YOUTUBE_STUDIO_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const currentUrl = page.url();
    const title = await page.title();
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
    await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => undefined);

    const status = isUnauthorizedUrl(currentUrl, bodyText) ? 'UNAUTHORIZED' : 'AUTHORIZED';
    console.log(`[STRICT-AUTH] ${profile.name}: ${status} ${currentUrl}`);

    await context.close().catch(() => undefined);

    return {
      ...profile,
      status,
      currentUrl,
      title,
      screenshotPath,
      browserEngine,
      checkedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    const errorMsg = error.message || String(error);
    console.error(`[STRICT-AUTH] ${profile.name}: ERROR - ${errorMsg}`);
    return {
      ...profile,
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      screenshotPath,
      errorMessage: errorMsg,
      checkedAt: new Date().toISOString(),
    };
  }
}

function printTroubleshootingGuide(results: ProfileCheckResult[]): void {
  const failed = results.filter(r => r.status !== 'AUTHORIZED');
  if (failed.length === 0) return;

  console.log('\\n[TROUBLESHOOTING] Authorization issues detected:');
  for (const result of failed) {
    if (result.status === 'ERROR') {
      console.log(`  - ${result.name}: Profile directory may be corrupted or missing. Check: ${result.userDataDir}`);
    } else if (result.status === 'UNAUTHORIZED') {
      console.log(`  - ${result.name}: Please sign in at ${YOUTUBE_STUDIO_URL}`);
      console.log(`    Screenshot: ${result.screenshotPath}`);
    }
  }
  console.log('  Required profiles: AskStudio (generation) + KAREN_AI (upload)');
  console.log('  Ensure both profiles are logged into YouTube Studio');
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);

  console.log('[STRICT-AUTH] Enhanced authorization verification started');
  console.log(`[STRICT-AUTH] profiles=${PROFILES_TO_CHECK.length}`);

  const results = await Promise.all(PROFILES_TO_CHECK.map(profile => verifyProfile(profile)));
  const authorizedCount = results.filter(r => r.status === 'AUTHORIZED').length;
  const unauthorizedCount = results.filter(r => r.status === 'UNAUTHORIZED').length;
  const errorCount = results.filter(r => r.status === 'ERROR').length;
  const strictReady = authorizedCount === PROFILES_TO_CHECK.length;

  const report: StrictRealAuthReport = {
    generatedAt: new Date().toISOString(),
    strictReady,
    totalProfiles: PROFILES_TO_CHECK.length,
    authorizedCount,
    unauthorizedCount,
    errorCount,
    results
  };

  const reportPath = path.join(ARTIFACT_DIR, `strict_real_auth_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[STRICT-AUTH] report=${reportPath}`);

  printTroubleshootingGuide(results);

  if (!strictReady) {
    process.exitCode = 2;
  }
}

// Only run main() when invoked directly (not when imported as module)
// This prevents double-execution in ES module contexts
if (process.argv[1]?.endsWith('verify_strict_real_auth.ts')) {
  main().catch((error) => {
    console.error(`[STRICT-AUTH] failed: ${error.message}`);
    process.exit(1);
  });
}

export { main as runAuthorizationCheck };