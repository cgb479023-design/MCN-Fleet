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
  browserEngine?: string;
  checkedAt: string;
}

interface VerifyProfileOptions {
  skipAuthorizedHold?: boolean;
}

interface StrictRealAuthReport {
  generatedAt: string;
  ownerOnly: true;
  strictReady: boolean;
  allAuthorized: boolean;
  totalProfiles: number;
  authorizedCount: number;
  unauthorizedCount: number;
  errorCount: number;
  results: ProfileCheckResult[];
}

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'strict-real-preflight');
const YOUTUBE_STUDIO_URL = 'https://studio.youtube.com/';
const CHROMIUM_EXECUTABLE_PATH = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const HOLD_ON_SUCCESS = String(process.env.STRICT_REAL_AUTH_HOLD_ON_SUCCESS || '').trim().toLowerCase() === 'true';
const LAUNCH_TIMEOUT_MS = Math.max(Number(process.env.STRICT_REAL_AUTH_LAUNCH_TIMEOUT_MS || 45000), 10000);
const PROFILE_VERIFY_ATTEMPTS = Math.max(Number(process.env.STRICT_REAL_AUTH_VERIFY_ATTEMPTS || 2), 1);
const HEADED_VERIFY_PROFILES = new Set(
  String(process.env.STRICT_REAL_AUTH_HEADED_PROFILES || 'KAREN_AI')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
);
const MANUAL_OVERRIDE_WINDOW_MS = Math.max(Number(process.env.STRICT_REAL_AUTH_MANUAL_OVERRIDE_WINDOW_MS || 1800000), 60000);

const PROFILES_TO_CHECK: ProfileCheck[] = [
  { name: 'AskStudio', userDataDir: path.join(process.cwd(), '.playwright-userData', 'askstudio'), role: 'generation' },
  { name: 'KAREN_AI', userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI'), role: 'upload' },
];

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function getHoldReleasePath(profile: ProfileCheck): string {
  return path.join(ARTIFACT_DIR, `release_${profile.name}.signal`);
}

function getHoldNoticePath(profile: ProfileCheck): string {
  return path.join(ARTIFACT_DIR, `hold_${profile.name}.json`);
}

function getProfileCookiesPath(profile: ProfileCheck): string {
  return path.join(process.cwd(), '.playwright-fleet', `cookies_${profile.name.toLowerCase()}.json`);
}

function getProfileStorageStatePath(profile: ProfileCheck): string {
  return path.join(ARTIFACT_DIR, `${profile.name.toLowerCase()}_storage_state.json`);
}

function getManualAuthOverridePath(profile: ProfileCheck): string {
  return path.join(ARTIFACT_DIR, `manual_auth_override_${profile.name}.json`);
}

function getFreshManualAuthOverride(profile: ProfileCheck): { authorizedAt: string; source?: string } | null {
  const overridePath = getManualAuthOverridePath(profile);
  if (!fs.existsSync(overridePath)) return null;

  try {
    const raw = JSON.parse(fs.readFileSync(overridePath, 'utf8').replace(/^\uFEFF/, ''));
    if (raw?.status !== 'MANUAL_AUTHORIZED' || typeof raw?.authorizedAt !== 'string') return null;
    const normalizedAuthorizedAt = raw.authorizedAt.replace(/(\.\d{3})\d+(?=[+-]\d{2}:\d{2}$)/, '$1');
    const authorizedAtMs = Date.parse(normalizedAuthorizedAt);
    if (!Number.isFinite(authorizedAtMs)) return null;
    if (Date.now() - authorizedAtMs > MANUAL_OVERRIDE_WINDOW_MS) return null;
    return {
      authorizedAt: normalizedAuthorizedAt,
      source: typeof raw?.source === 'string' ? raw.source : undefined,
    };
  } catch {
    return null;
  }
}

async function persistAuthorizedSession(context: BrowserContext, profile: ProfileCheck): Promise<void> {
  const cookiesPath = getProfileCookiesPath(profile);
  const storageStatePath = getProfileStorageStatePath(profile);
  ensureDir(path.dirname(cookiesPath));
  ensureDir(path.dirname(storageStatePath));

  const cookies = await context.cookies().catch(() => []);
  fs.writeFileSync(cookiesPath, JSON.stringify(cookies, null, 2), 'utf8');
  await context.storageState({ path: storageStatePath }).catch(() => undefined);
  console.log(`[STRICT-AUTH] ${profile.name}: persisted session to ${cookiesPath}`);
}

async function waitForManualCloseConfirmation(profile: ProfileCheck, currentUrl: string): Promise<void> {
  const releasePath = getHoldReleasePath(profile);
  const noticePath = getHoldNoticePath(profile);

  try { fs.rmSync(releasePath, { force: true }); } catch {}
  fs.writeFileSync(noticePath, JSON.stringify({
    profile: profile.name,
    status: 'AUTHORIZED_HOLD',
    currentUrl,
    releasePath,
    generatedAt: new Date().toISOString(),
  }, null, 2), 'utf8');

  console.log(`[STRICT-AUTH] ${profile.name}: authorization succeeded, keeping window open until release file exists: ${releasePath}`);
  while (!fs.existsSync(releasePath)) {
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  try { fs.rmSync(releasePath, { force: true }); } catch {}
  try { fs.rmSync(noticePath, { force: true }); } catch {}
}

function isUnauthorizedUrl(url: string, bodyText: string): boolean {
  return /accounts\.google\.com|signin|ServiceLogin|login/i.test(url)
    || /verify it'?s you|help keep your account secure|to help keep your account secure/i.test(bodyText)
    || /email or phone|password|邮箱或电话号码|继续使用 YouTube/i.test(bodyText);
}

function isTransientBrowserFailure(message: string): boolean {
  return /Target page, context or browser has been closed|launchPersistentContext timeout|browserType\.launchPersistentContext/i.test(message);
}

async function collectPageSignals(page: any): Promise<{
  currentUrl: string;
  title: string;
  bodyText: string;
  hasStudioApp: boolean;
  authorized: boolean;
  unauthorized: boolean;
}> {
  const currentUrl = page.url();
  const title = await page.title().catch(() => 'N/A');
  const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '').catch(() => '');
  const hasStudioApp = await page.evaluate(() => Boolean(document.querySelector('ytcp-app'))).catch(() => false);
  const unauthorized = isUnauthorizedUrl(currentUrl, bodyText);
  const authorized = /studio\.youtube\.com/i.test(currentUrl) && hasStudioApp && !unauthorized;
  return { currentUrl, title, bodyText, hasStudioApp, authorized, unauthorized };
}

async function tryAdvanceGoogleInterruption(page: any, currentUrl: string, bodyText: string): Promise<boolean> {
  let advanced = false;
  const isAccountChooser =
    /accounts\.google\.com/i.test(currentUrl)
    && /choose an account|选择账号|use another account|使用其他账号|remove an account|移除账号|Mark Bobl|bat08738@gmail\.com/i.test(bodyText);

  if (isAccountChooser) {
    const clickCandidates = [
      page.getByText(/bat08738@gmail\.com/i).first(),
      page.getByText(/Mark Bobl/i).first(),
      page.getByText(/Use another account/i).first(),
      page.locator('[data-identifier="bat08738@gmail.com"]').first(),
      page.locator('[role="button"]').filter({ hasText: /Mark Bobl|bat08738@gmail\.com|Use another account/i }).first(),
    ];
    for (const candidate of clickCandidates) {
      if (await candidate.count().catch(() => 0)) {
        const clicked = await candidate.click({ timeout: 5000, force: true }).then(() => true).catch(() => false);
        if (clicked) {
          await page.waitForTimeout(2500);
          advanced = true;
          break;
        }
      }
    }
    if (!advanced) {
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press('Tab').catch(() => undefined);
        await page.waitForTimeout(200);
      }
      const submitted = await page.keyboard.press('Enter').then(() => true).catch(() => false);
      if (submitted) {
        await page.waitForTimeout(2500);
        advanced = true;
      }
    }
  }

  if (/verify it'?s you|help keep your account secure|to help keep your account secure/i.test(bodyText)) {
    const nextBtn = page.getByRole('button', { name: /^Next$/i }).first();
    if (await nextBtn.count().catch(() => 0)) {
      const clicked = await nextBtn.click({ timeout: 5000 }).then(() => true).catch(() => false);
      if (clicked) {
        await page.waitForTimeout(3000);
        advanced = true;
      }
    }
  }

  return advanced;
}

async function getPlaywrightProxy(): Promise<{ server: string } | undefined> {
  const disableProxy = String(process.env.PLAYWRIGHT_DISABLE_PROXY || '').trim().toLowerCase();
  if (disableProxy === '1' || disableProxy === 'true' || disableProxy === 'yes' || disableProxy === 'on') {
    return undefined;
  }

  const direct = String(process.env.PLAYWRIGHT_PROXY_SERVER || '').trim();
  if (direct) return { server: direct };

  const clashConfigPath = path.join(process.cwd(), 'config', 'clash.json');
  if (!fs.existsSync(clashConfigPath)) return undefined;

  try {
    const cfg = JSON.parse(fs.readFileSync(clashConfigPath, 'utf-8'));
    const tunMode = cfg?.tunMode !== undefined ? Boolean(cfg.tunMode) : true;
    if (tunMode) return undefined;
    const port = cfg?.mixedPort || 7890;
    return { server: `http://127.0.0.1:${port}` };
  } catch {
    return undefined;
  }
}

async function launchProfileContext(userDataDir: string, profileName: string, headless: boolean = true): Promise<{ context: BrowserContext; browserEngine: string }> {
  // Aggressively clean ALL Chromium singleton/lock files before launching
  const lockPatterns = ['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', '.parentlock', 'lock', 'RemoteDebuggingSocket'];
  for (const pat of lockPatterns) {
    try { fs.rmSync(path.join(userDataDir, pat), { recursive: true, force: true }); } catch {}
    try { fs.rmSync(path.join(userDataDir, 'Default', pat), { recursive: true, force: true }); } catch {}
  }
  // Also clean any dangling ChromeDebugging files
  try {
    const files = fs.readdirSync(userDataDir);
    for (const f of files) {
      if (f.startsWith('ChromeDebugging') || f.startsWith('devtools-')) {
        try { fs.rmSync(path.join(userDataDir, f), { recursive: true, force: true }); } catch {}
      }
    }
  } catch {}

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

  const proxy = await getPlaywrightProxy();

  const launchWithTimeout = new Promise<BrowserContext>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`launchPersistentContext timeout for ${profileName} (${LAUNCH_TIMEOUT_MS}ms)`)),
      LAUNCH_TIMEOUT_MS
    );
    chromium.launchPersistentContext(userDataDir, {
      headless,
      executablePath: CHROMIUM_EXECUTABLE_PATH || undefined,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      args,
      proxy,
    }).then(ctx => {
      clearTimeout(timer);
      resolve(ctx);
    }).catch(err => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const context = await launchWithTimeout;

  return {
    browserEngine: CHROMIUM_EXECUTABLE_PATH ? `external-chromium:${CHROMIUM_EXECUTABLE_PATH}` : 'playwright-chromium',
    context
  };
}

async function waitForManualAuthorization(profile: ProfileCheck): Promise<void> {
  const rawTimeout = Number(process.env.STRICT_REAL_AUTH_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) ? rawTimeout : 900000;
  const startedAt = Date.now();
  const { context } = await launchProfileContext(profile.userDataDir, profile.name, false);
  const page = await context.newPage();

  try {
    await page.goto(YOUTUBE_STUDIO_URL, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => undefined);
    await page.waitForTimeout(3000);

    const hasDeadline = timeoutMs > 0;
    while (!hasDeadline || Date.now() - startedAt < timeoutMs) {
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => undefined);
      const currentUrl = page.url();
      const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2500) || '').catch(() => '');
      const unauthorized = isUnauthorizedUrl(currentUrl, bodyText);
      const isStudio = /studio\.youtube\.com/i.test(currentUrl);
      const hasStudioApp = await page.evaluate(() => Boolean(document.querySelector('ytcp-app'))).catch(() => false);

      if (isStudio && hasStudioApp && !unauthorized) {
        await persistAuthorizedSession(context, profile);
        if (HOLD_ON_SUCCESS) {
          await waitForManualCloseConfirmation(profile, currentUrl);
        }
        await persistAuthorizedSession(context, profile);
        await page.waitForTimeout(2000);
        return;
      }

      await tryAdvanceGoogleInterruption(page, currentUrl, bodyText);
      await page.waitForTimeout(3000);
    }
  } finally {
    await context.close().catch(() => undefined);
  }
  throw new Error(`Strict-real authorization wait timeout for profile ${profile.name}.`);
}

async function verifyProfile(profile: ProfileCheck, options: VerifyProfileOptions = {}): Promise<ProfileCheckResult> {
  const screenshotPath = path.join(ARTIFACT_DIR, `strict_${profile.name}_${stamp()}.png`);
  const useHeadedVerification = HEADED_VERIFY_PROFILES.has(profile.name);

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

  // Clean lock files proactively to prevent lock collision & Access Violation crash
  const lockFiles = ['LOCK', 'SingletonCookie', 'SingletonLock', 'SingletonSocket', 'parent.lock', 'lock', '.parentlock'];
  for (const lf of lockFiles) {
    const lockPath = path.join(profile.userDataDir, lf);
    try { fs.rmSync(lockPath, { recursive: true, force: true }); } catch {}
  }

  let lastErrorMessage: string | undefined;
  for (let attempt = 1; attempt <= PROFILE_VERIFY_ATTEMPTS; attempt += 1) {
    let context: BrowserContext | null = null;
    try {
      const launched = await launchProfileContext(profile.userDataDir, profile.name, !useHeadedVerification);
      context = launched.context;
      const browserEngine = launched.browserEngine;
      const page = context.pages()[0] || await context.newPage();

      let navAttempt = 0;
      const maxNavAttempts = 3;
      while (navAttempt < maxNavAttempts) {
        try {
          await page.goto(YOUTUBE_STUDIO_URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
          await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => undefined);
          await page.waitForTimeout(3000);
          let signals = await collectPageSignals(page);
          if (!signals.authorized && signals.unauthorized) {
            const advanced = await tryAdvanceGoogleInterruption(page, signals.currentUrl, signals.bodyText);
            if (advanced) {
              await page.waitForTimeout(3000);
              signals = await collectPageSignals(page);
            }
          }
          if (signals.authorized || signals.unauthorized) break;
          navAttempt++;
          if (navAttempt >= maxNavAttempts) {
            console.warn(`[STRICT-AUTH] ${profile.name}: studio state remained ambiguous after ${maxNavAttempts} navigations.`);
            break;
          }
          console.warn(`[STRICT-AUTH] ${profile.name}: ambiguous page state after navigation. Retrying in 3s...`);
          await page.waitForTimeout(3000);
        } catch (err: any) {
          navAttempt++;
          if (navAttempt >= maxNavAttempts) throw err;
          console.warn(`[STRICT-AUTH] ${profile.name} navigation attempt ${navAttempt}/${maxNavAttempts} failed (${err.message}). Retrying in 5 seconds...`);
          await page.waitForTimeout(5000);
        }
      }

      const signals = await collectPageSignals(page);
      await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => undefined);

      const status: ProfileStatus = signals.authorized ? 'AUTHORIZED' : 'UNAUTHORIZED';
      console.log(`[STRICT-AUTH] ${profile.name}: ${status} ${signals.currentUrl}`);

      if (status === 'AUTHORIZED' && HOLD_ON_SUCCESS && !options.skipAuthorizedHold) {
        await persistAuthorizedSession(context, profile);
        await waitForManualCloseConfirmation(profile, signals.currentUrl);
        await persistAuthorizedSession(context, profile);
        await page.waitForTimeout(2000);
      }

      if (status === 'UNAUTHORIZED' && String(process.env.STRICT_REAL_AUTH_BLOCKING || '').toLowerCase() === 'true') {
        await context.close().catch(() => undefined);
        context = null;
        console.log(`[STRICT-AUTH] ${profile.name}: awaiting manual authorization in headed browser...`);
        await waitForManualAuthorization(profile);
        return await verifyProfile({ ...profile }, { skipAuthorizedHold: true });
      }

      await context.close().catch(() => undefined);
      context = null;

      const manualOverride = status === 'UNAUTHORIZED' ? getFreshManualAuthOverride(profile) : null;
      if (manualOverride) {
        console.warn(
          `[STRICT-AUTH] ${profile.name}: accepting recent manual native-Chrome authorization override from ${manualOverride.authorizedAt}.`
        );
        return {
          ...profile,
          status: 'AUTHORIZED',
          currentUrl: signals.currentUrl,
          title: `${signals.title} [manual-override]`,
          screenshotPath,
          browserEngine,
          checkedAt: new Date().toISOString(),
        };
      }

      if (status === 'AUTHORIZED' || attempt >= PROFILE_VERIFY_ATTEMPTS) {
        return {
          ...profile,
          status,
          currentUrl: signals.currentUrl,
          title: signals.title,
          screenshotPath,
          browserEngine,
          checkedAt: new Date().toISOString(),
        };
      }

      console.warn(`[STRICT-AUTH] ${profile.name}: unauthorized on attempt ${attempt}/${PROFILE_VERIFY_ATTEMPTS}. Retrying once after cooldown...`);
      await new Promise(resolve => setTimeout(resolve, 3000));
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      lastErrorMessage = errorMsg;
      console.error(`[STRICT-AUTH] ${profile.name}: ERROR - ${errorMsg}`);
      await context?.close().catch(() => undefined);

      const manualOverride = getFreshManualAuthOverride(profile);
      if (manualOverride) {
        console.warn(
          `[STRICT-AUTH] ${profile.name}: accepting recent manual native-Chrome authorization override after browser error from ${manualOverride.authorizedAt}.`
        );
        return {
          ...profile,
          status: 'AUTHORIZED',
          currentUrl: YOUTUBE_STUDIO_URL,
          title: 'manual-override-after-browser-error',
          screenshotPath,
          errorMessage: errorMsg,
          checkedAt: new Date().toISOString(),
        };
      }

      if (attempt < PROFILE_VERIFY_ATTEMPTS && isTransientBrowserFailure(errorMsg)) {
        console.warn(`[STRICT-AUTH] ${profile.name}: transient browser failure on attempt ${attempt}/${PROFILE_VERIFY_ATTEMPTS}. Retrying in 5 seconds...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
        continue;
      }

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

  return {
    ...profile,
    status: 'ERROR',
    currentUrl: 'N/A',
    title: 'N/A',
    screenshotPath,
    errorMessage: lastErrorMessage || `Unknown verification failure for ${profile.name}`,
    checkedAt: new Date().toISOString(),
  };
}

function printTroubleshootingGuide(results: ProfileCheckResult[]): void {
  const failed = results.filter(r => r.status !== 'AUTHORIZED');
  if (failed.length === 0) return;

  console.log('\n[TROUBLESHOOTING] Authorization issues detected:');
  for (const result of failed) {
    if (result.status === 'ERROR') {
      console.log(`  - ${result.name}: Error during verification. ${result.errorMessage}`);
    } else if (result.status === 'UNAUTHORIZED') {
      console.log(`  - ${result.name}: Please sign in at ${YOUTUBE_STUDIO_URL}`);
      console.log(`    Screenshot: ${result.screenshotPath}`);
    }
  }
  console.log('  Required profiles: AskStudio (generation) + KAREN_AI (upload)');
  console.log('  Ensure both profiles are logged into YouTube Studio');
}

async function runAuthorizationCheck(): Promise<StrictRealAuthReport> {
  ensureDir(ARTIFACT_DIR);

  console.log('[STRICT-AUTH] Enhanced authorization verification started');
  console.log(`[STRICT-AUTH] profiles=${PROFILES_TO_CHECK.length}`);

  const results: ProfileCheckResult[] = [];
  for (const profile of PROFILES_TO_CHECK) {
    results.push(await verifyProfile(profile));
    await new Promise(resolve => setTimeout(resolve, 8000));
  }
  const authorizedCount = results.filter(r => r.status === 'AUTHORIZED').length;
  const unauthorizedCount = results.filter(r => r.status === 'UNAUTHORIZED').length;
  const errorCount = results.filter(r => r.status === 'ERROR').length;
  const strictReady = authorizedCount === PROFILES_TO_CHECK.length;

  const report: StrictRealAuthReport = {
    generatedAt: new Date().toISOString(),
    ownerOnly: true,
    strictReady,
    allAuthorized: strictReady,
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
    throw new Error(`Strict-real authorization failed: ${authorizedCount}/${PROFILES_TO_CHECK.length} profiles authorized. Report: ${reportPath}`);
  }

  return report;
}

if (process.argv[1]?.endsWith('verify_strict_real_auth.ts')) {
  runAuthorizationCheck().catch((error) => {
    console.error(`[STRICT-AUTH] failed: ${error.message}`);
    process.exit(2);
  });
}

export { runAuthorizationCheck };
