import fs from 'fs';
import path from 'path';
import { chromium, type BrowserContext } from 'playwright';

type PlatformStatus = 'READY' | 'NEEDS_LOGIN_OR_REVIEW' | 'ERROR';

interface PlatformProbe {
  name: string;
  role: 'generation' | 'upload';
  userDataDir: string;
  url: string;
  loginPattern: RegExp;
  readyPattern?: RegExp;
  preferBundledChromium?: boolean;
  required?: boolean;
}

interface PlatformProbeResult {
  name: string;
  role: PlatformProbe['role'];
  userDataDir: string;
  required: boolean;
  status: PlatformStatus;
  currentUrl: string;
  title: string;
  bodySample: string;
  screenshotPath: string;
  errorMessage?: string;
  checkedAt: string;
}

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'video-platform-preflight');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const DEFAULT_VIDEO_PLATFORM = String(process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen').toLowerCase();

const probes: PlatformProbe[] = [
  {
    name: 'seedance_xiaoyunque',
    role: 'generation',
    userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE'),
    url: 'https://xyq.jianying.com/home?tab_name=home',
    loginPattern: /login|signin|passport|sso|captcha|verify|ServiceLogin/i,
    readyPattern: /Seedance|Agent|history|workspace|asset|generate|create|video/i,
    required: ['seedance_xiaoyunque', 'xiaoyunque', 'seedance'].includes(DEFAULT_VIDEO_PLATFORM),
  },
  {
    name: 'google_flow',
    role: 'generation',
    userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GOOGLE_FLOW'),
    url: 'https://labs.google/fx/tools/flow',
    loginPattern: /accounts\.google\.com|ServiceLogin|Sign in|Log in|Choose an account|Iniciar sesi|Inicia sesi|Selecciona una cuenta|Correo electr|Sesi.n cerrada|Usar otra cuenta/i,
    readyPattern: /Flow|Veo|create|generate|project/i,
    preferBundledChromium: true,
    required: ['google_flow', 'googleflow'].includes(DEFAULT_VIDEO_PLATFORM),
  },
  {
    name: 'geminigen',
    role: 'generation',
    userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN'),
    url: 'https://geminigen.ai/veo',
    loginPattern: /Login|Sign Up|Sign in|turnstile|captcha|cloudflare/i,
    readyPattern: /Veo|video|generate|history|studio/i,
    required: DEFAULT_VIDEO_PLATFORM === 'geminigen',
  },
  {
    name: 'youtube_upload_karen_ai',
    role: 'upload',
    userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI'),
    url: 'https://studio.youtube.com/',
    loginPattern: /accounts\.google\.com|ServiceLogin|email or phone|password|sign in/i,
    readyPattern: /Dashboard|Content|Analytics|Studio/i,
    required: true,
  },
];

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function launchContext(probe: PlatformProbe): Promise<BrowserContext> {
  const launchOptions = {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--mute-audio',
    ],
  };

  if (!probe.preferBundledChromium && fs.existsSync(EDGE_PATH)) {
    let edgeContext: BrowserContext | null = null;
    try {
      edgeContext = await chromium.launchPersistentContext(probe.userDataDir, {
        ...launchOptions,
        executablePath: EDGE_PATH,
      });
      const validationPage = await edgeContext.newPage();
      await validationPage.close().catch(() => undefined);
      return edgeContext;
    } catch (error: any) {
      if (edgeContext) await edgeContext.close().catch(() => undefined);
      const message = String(error?.message || error);
      if (!/Target page, context or browser has been closed|process did exit|profile.*in use/i.test(message)) {
        throw error;
      }
      console.warn(`[VIDEO-PREFLIGHT] Edge launch failed for ${probe.userDataDir}; retrying with bundled Chromium.`);
    }
  }

  return chromium.launchPersistentContext(probe.userDataDir, launchOptions);
}

async function probePlatform(probe: PlatformProbe): Promise<PlatformProbeResult> {
  const screenshotPath = path.join(ARTIFACT_DIR, `${probe.name}_${stamp()}.png`);
  if (!fs.existsSync(probe.userDataDir)) {
    return {
      name: probe.name,
      role: probe.role,
      userDataDir: probe.userDataDir,
      required: Boolean(probe.required),
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      bodySample: '',
      screenshotPath,
      errorMessage: `Profile directory does not exist: ${probe.userDataDir}`,
      checkedAt: new Date().toISOString(),
    };
  }

  let context: BrowserContext | null = null;
  try {
    context = await launchContext(probe);
    const page = await context.newPage();
    await page.goto(probe.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(2000);

    const currentUrl = page.url();
    const title = await page.title().catch(() => '');
    const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => undefined);

    const evidence = `${currentUrl}\n${title}\n${bodyText}`;
    const needsLogin = probe.loginPattern.test(evidence);
    const ready = probe.readyPattern ? probe.readyPattern.test(evidence) : true;

    return {
      name: probe.name,
      role: probe.role,
      userDataDir: probe.userDataDir,
      required: Boolean(probe.required),
      status: !needsLogin && ready ? 'READY' : 'NEEDS_LOGIN_OR_REVIEW',
      currentUrl,
      title,
      bodySample: bodyText.slice(0, 500).replace(/\s+/g, ' '),
      screenshotPath,
      checkedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    return {
      name: probe.name,
      role: probe.role,
      userDataDir: probe.userDataDir,
      required: Boolean(probe.required),
      status: 'ERROR',
      currentUrl: 'N/A',
      title: 'N/A',
      bodySample: '',
      screenshotPath,
      errorMessage: error.message || String(error),
      checkedAt: new Date().toISOString(),
    };
  } finally {
    if (context) await context.close().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);
  const results: PlatformProbeResult[] = [];
  for (const probe of probes) {
    const result = await probePlatform(probe);
    results.push(result);
    const detail = result.errorMessage ? ` :: ${result.errorMessage.split('\n')[0]}` : '';
    const gate = result.required ? 'required' : 'optional';
    console.log(`[VIDEO-PREFLIGHT] ${result.name} (${gate}): ${result.status} ${result.currentUrl}${detail}`);
  }

  const requiredResults = results.filter((result) => result.required);
  const report = {
    generatedAt: new Date().toISOString(),
    defaultVideoPlatform: DEFAULT_VIDEO_PLATFORM,
    allReady: requiredResults.every((result) => result.status === 'READY'),
    requiredReadyCount: requiredResults.filter((result) => result.status === 'READY').length,
    requiredCount: requiredResults.length,
    readyCount: results.filter((result) => result.status === 'READY').length,
    needsLoginOrReviewCount: results.filter((result) => result.status === 'NEEDS_LOGIN_OR_REVIEW').length,
    errorCount: results.filter((result) => result.status === 'ERROR').length,
    results,
  };

  const reportPath = path.join(ARTIFACT_DIR, `video_platform_readiness_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[VIDEO-PREFLIGHT] report=${reportPath}`);

  if (!report.allReady) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(`[VIDEO-PREFLIGHT] failed: ${error.message}`);
  process.exit(1);
});
