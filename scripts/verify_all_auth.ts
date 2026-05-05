import fs from 'fs';
import path from 'path';
import { chromium, type BrowserContext } from 'playwright';

type ProfileStatus = 'AUTHORIZED' | 'UNAUTHORIZED' | 'ERROR';
type ProfileRole = 'generation' | 'upload';

interface ProfileCheck {
  name: string;
  userDataDir: string;
  role: ProfileRole;
}

interface ProfileCheckResult extends ProfileCheck {
  status: ProfileStatus;
  currentUrl: string;
  title: string;
  screenshotPath: string;
  errorMessage?: string;
  checkedAt: string;
}

interface AuthReport {
  generatedAt: string;
  ownerOnly: true;
  allAuthorized: boolean;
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
  { name: 'askstudio', userDataDir: path.join(process.cwd(), '.playwright-userData', 'askstudio'), role: 'generation' },
  { name: 'karen_ai', userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI'), role: 'upload' },
];

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function isUnauthorizedUrl(url: string, bodyText: string): boolean {
  return /accounts\.google\.com|signin|ServiceLogin|login/i.test(url)
    || /email or phone|password|signin|login/i.test(bodyText);
}

async function launchContext(userDataDir: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(userDataDir, {
    headless: true,
    executablePath: fs.existsSync(EDGE_PATH) ? EDGE_PATH : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
  });
}

async function verifyProfile(profile: ProfileCheck): Promise<ProfileCheckResult> {
  const screenshotPath = path.join(ARTIFACT_DIR, `auth_${profile.name}_${stamp()}.png`);

  if (!fs.existsSync(profile.userDataDir)) {
    return {
      ...profile,
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      screenshotPath,
      errorMessage: `Profile directory does not exist: ${profile.userDataDir}`,
      checkedAt: new Date().toISOString(),
    };
  }

  let context: BrowserContext | null = null;
  try {
    context = await launchContext(profile.userDataDir);
    const page = await context.newPage();
    await page.goto(YOUTUBE_STUDIO_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const currentUrl = page.url();
    const title = await page.title();
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
    await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => undefined);

    return {
      ...profile,
      status: isUnauthorizedUrl(currentUrl, bodyText) ? 'UNAUTHORIZED' : 'AUTHORIZED',
      currentUrl,
      title,
      screenshotPath,
      checkedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    return {
      ...profile,
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      screenshotPath,
      errorMessage: error.message || String(error),
      checkedAt: new Date().toISOString(),
    };
  } finally {
    await context?.close().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);

  console.log('[AUTH-PREFLIGHT] owner-only auth verification started');
  console.log(`[AUTH-PREFLIGHT] profiles=${PROFILES_TO_CHECK.length}`);

  const results = await Promise.all(PROFILES_TO_CHECK.map(profile => verifyProfile(profile)));
  const authorizedCount = results.filter(result => result.status === 'AUTHORIZED').length;
  const unauthorizedCount = results.filter(result => result.status === 'UNAUTHORIZED').length;
  const errorCount = results.filter(result => result.status === 'ERROR').length;
  const allAuthorized = authorizedCount === PROFILES_TO_CHECK.length;

  const report: AuthReport = {
    generatedAt: new Date().toISOString(),
    ownerOnly: true,
    allAuthorized,
    totalProfiles: PROFILES_TO_CHECK.length,
    authorizedCount,
    unauthorizedCount,
    errorCount,
    results,
  };

  const reportPath = path.join(ARTIFACT_DIR, `auth_verification_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  for (const result of results) {
    console.log(`[AUTH-PREFLIGHT] ${result.name}: ${result.status} ${result.currentUrl}`);
    if (result.errorMessage) console.log(`[AUTH-PREFLIGHT] ${result.name}: ${result.errorMessage}`);
  }
  console.log(`[AUTH-PREFLIGHT] report=${reportPath}`);

  if (!allAuthorized) {
    console.log('[AUTH-PREFLIGHT] required profiles: askstudio + KAREN_AI only');
    console.log('[AUTH-PREFLIGHT] secondary-account automation is disabled by growth compliance policy');
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(`[AUTH-PREFLIGHT] failed: ${error.message}`);
  process.exit(1);
});
