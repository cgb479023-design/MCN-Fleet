import fs from 'fs';
import path from 'path';
import { chromium, Page, Response } from 'playwright';

type ApiCapture = {
  url: string;
  status: number;
  ok: boolean;
  body: unknown;
};

type WorkflowResult = {
  name: string;
  passed: boolean;
  details: string;
  api?: ApiCapture;
};

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';
const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'e2e-web');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '');
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, 1000);
  }
}

async function captureApi(response: Response): Promise<ApiCapture> {
  return {
    url: response.url(),
    status: response.status(),
    ok: response.ok(),
    body: await parseResponseBody(response)
  };
}

async function waitForApi(
  page: Page,
  predicate: (response: Response) => boolean,
  action: () => Promise<void>,
  timeout = 30000
) {
  const responsePromise = page.waitForResponse(predicate, { timeout });
  await action();
  const response = await responsePromise;
  return captureApi(response);
}

async function dumpDiagnostics(page: Page, label: string) {
  ensureDir(ARTIFACT_DIR);
  const base = path.join(ARTIFACT_DIR, `${stamp()}_${label}`);
  await fs.promises.writeFile(`${base}.html`, await page.content(), 'utf8');
  await page.screenshot({ path: `${base}.png`, fullPage: true });
}

async function semanticClick(page: Page, candidates: Array<() => Promise<void>>, label: string) {
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      await candidates[i]();
      return;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(500 * (i + 1));
    }
  }

  await dumpDiagnostics(page, `${label}-click-failed`);
  throw new Error(`Semantic click failed for ${label}: ${String(lastError)}`);
}

async function ensureIgniteReady(page: Page): Promise<void> {
  const resuscitationButton = page.getByTestId('ignite-resuscitate-btn');
  if (!(await resuscitationButton.count())) {
    return;
  }

  const visible = await resuscitationButton.first().isVisible().catch(() => false);
  if (!visible) {
    return;
  }

  const api = await waitForApi(
    page,
    (response) =>
      response.url().includes('/api/fleet/resuscitate') &&
      response.request().method() === 'POST',
    async () => {
      await semanticClick(
        page,
        [
          () => resuscitationButton.first().click({ timeout: 8000 }),
          () => page.getByRole('button', { name: /willpower\s+resuscitation/i }).first().click({ timeout: 8000 })
        ],
        'resuscitate-core'
      );
    }
  );

  if (!api.ok) {
    throw new Error(`/api/fleet/resuscitate returned HTTP ${api.status}`);
  }

  await page.getByText(/rebooting|online & hunting|generate plan|ignition active/i).first().waitFor({ timeout: 15000 });
}

async function verifyLanding(page: Page): Promise<WorkflowResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.goto(BASE_URL, { waitUntil: 'commit', timeout: 60000 });
      await page.waitForLoadState('domcontentloaded', { timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(2000 * (attempt + 1));
    }
  }

  if (lastError) {
    throw lastError;
  }

  await page.getByTestId('nav-ignite').waitFor({ timeout: 15000 });
  await page.getByTestId('view-ignite').waitFor({ timeout: 15000 });

  return {
    name: 'Ignite Landing',
    passed: true,
    details: `Loaded ${BASE_URL} and detected Ignite landing signals.`
  };
}

async function verifyGeneratePlan(page: Page): Promise<WorkflowResult> {
  await ensureIgniteReady(page);

  const rawPlan = JSON.stringify({
    title: 'Wait! The machine answered instantly 😱',
    description: 'A generic adult shopper slaps an unbranded self-checkout and gets a harmless splash payoff.',
    pinnedComment: 'Wait! Did the ending loop catch you?',
    preferredPlatform: 'geminigen',
    videoPrompt: 'CCTV footage of a generic adult shopper tapping an unbranded self-checkout machine. The final frame matches the opening frame for a seamless loop. Photorealistic grainy low-fi vertical recording.',
    viralProtocol: {
      hookWindowSeconds: 0.8,
      patternInterruptSecond: 1.2,
      maxShotDurationSeconds: 2.5,
      payoffStartSecond: 4.5,
      payoffEndSecond: 7.5,
      totalDurationSeconds: 8.9,
      loopClosure: true,
      requiredAesthetic: 'CCTV footage',
      conflictType: 'Human vs Smart Device'
    },
    tags: ['AI'],
    playlists: ['Shorts'],
    alteredContent: 'YES'
  });

  const api = await page.evaluate(async ({ rawPlanPayload }) => {
    const response = await fetch('/api/evolution/closed-loop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelId: 'KAREN_AI',
        preferredPlatform: 'geminigen',
        collectSense: false,
        createManifest: true,
        rawPlan: rawPlanPayload
      })
    });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text.slice(0, 1000);
    }
    return {
      url: response.url,
      status: response.status,
      ok: response.ok,
      body
    };
  }, { rawPlanPayload: rawPlan }) as ApiCapture;

  if (!api.ok) {
    throw new Error(`/api/evolution/closed-loop returned HTTP ${api.status}`);
  }

  const body = api.body as any;
  const planId = body?.data?.manifestId;
  if (!body?.status || body.status !== 'success' || !planId) {
    throw new Error(`Unexpected generate response: ${JSON.stringify(body)}`);
  }

  return {
    name: 'Generate Plan',
    passed: true,
    details: `Created deterministic closed-loop manifest ${planId}.`,
    api
  };
}

async function verifyPlanView(page: Page, expectedPlanId: string): Promise<WorkflowResult> {
  const api = await waitForApi(
    page,
    (response) =>
      response.url().includes('/api/ypp/plan') &&
      response.request().method() === 'GET',
    async () => {
      await semanticClick(
        page,
        [
          () => page.getByTestId('nav-plan').click({ timeout: 8000 }),
          () => page.getByRole('button', { name: /plan/i }).click({ timeout: 8000 })
        ],
        'plan-nav'
      );
    }
  );

  if (!api.ok) {
    throw new Error(`/api/ypp/plan returned HTTP ${api.status}`);
  }

  await page.getByTestId('view-plan').waitFor({ timeout: 15000 });
  await page.getByTestId('publish-plan-queue').waitFor({ timeout: 15000 });
  await page.locator(`[data-testid="publish-plan-row"][data-plan-id="${expectedPlanId}"]`).waitFor({ timeout: 20000 });

  const body = api.body as any;
  const items = Array.isArray(body?.data) ? body.data : [];
  const matched = items.find((item: any) => item?.id === expectedPlanId);
  if (!matched) {
    throw new Error(`Generated plan ${expectedPlanId} not found in /api/ypp/plan payload.`);
  }

  return {
    name: 'Plan Queue Sync',
    passed: true,
    details: `Plan page listed generated plan ${expectedPlanId} with status=${matched.status}.`,
    api
  };
}

async function verifyFleetView(page: Page): Promise<WorkflowResult> {
  const api = await waitForApi(
    page,
    (response) =>
      response.url().includes('/api/fleet/status') &&
      response.request().method() === 'GET',
    async () => {
      await semanticClick(
        page,
        [
          () => page.getByTestId('nav-fleet').click({ timeout: 8000 }),
          () => page.getByRole('button', { name: /fleet/i }).click({ timeout: 8000 })
        ],
        'fleet-nav'
      );
    }
  );

  if (!api.ok) {
    throw new Error(`/api/fleet/status returned HTTP ${api.status}`);
  }

  await page.getByTestId('view-fleet').waitFor({ timeout: 15000 });
  await page.getByTestId('fleet-lineage-tree').waitFor({ timeout: 15000 });

  const body = api.body as any;
  const items = Array.isArray(body?.data) ? body.data : [];
  if (items.length === 0) {
    throw new Error('Fleet status returned an empty node list.');
  }

  return {
    name: 'Fleet Status',
    passed: true,
    details: `Fleet dashboard loaded ${items.length} node(s) from /api/fleet/status.`,
    api
  };
}

async function verifyAddNode(page: Page): Promise<WorkflowResult> {
  const unique = Date.now().toString().slice(-6);
  const channelUrl = `https://youtube.com/@codex_e2e_${unique}`;
  const niche = 'AI News & Updates';

  await page.getByTestId('fleet-url-input').fill(channelUrl);
  await page.getByTestId('fleet-niche-select').selectOption({ label: niche });

  const api = await waitForApi(
    page,
    (response) =>
      response.url().includes('/api/fleet/add') &&
      response.request().method() === 'POST',
    async () => {
      await semanticClick(
        page,
        [
          () => page.getByTestId('fleet-add-channel-btn').click({ timeout: 8000 }),
          () => page.getByRole('button', { name: /syncing|点火激活/i }).click({ timeout: 8000 })
        ],
        'add-node'
      );
    }
  );

  if (!api.ok) {
    throw new Error(`/api/fleet/add returned HTTP ${api.status}`);
  }

  const body = api.body as any;
  const node = body?.data;
  if (body?.status !== 'success' || !node?.id || node?.niche !== niche) {
    throw new Error(`Unexpected add-node response: ${JSON.stringify(body)}`);
  }

  await page.getByText(node.id, { exact: false }).first().waitFor({ timeout: 20000 }).catch(() => undefined);

  return {
    name: 'Add Node',
    passed: true,
    details: `Added node ${node.id} for ${channelUrl}.`,
    api
  };
}

async function main() {
  ensureDir(ARTIFACT_DIR);
  const browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-software-rasterizer'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  const results: WorkflowResult[] = [];

  try {
    results.push(await verifyLanding(page));
    const generateResult = await verifyGeneratePlan(page);
    results.push(generateResult);
    const generatedPlanId = ((generateResult.api?.body as any)?.data?.manifestId as string)
      || ((generateResult.api?.body as any)?.data?.plan_id as string);
    results.push(await verifyPlanView(page, generatedPlanId));
    results.push(await verifyFleetView(page));
    results.push(await verifyAddNode(page));

    const report = {
      success: results.every((item) => item.passed),
      baseUrl: BASE_URL,
      generatedAt: new Date().toISOString(),
      results
    };

    const reportPath = path.join(ARTIFACT_DIR, `report_${stamp()}.json`);
    await fs.promises.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[E2E-WEB] PASS ${reportPath}`);
  } catch (error: any) {
    await dumpDiagnostics(page, 'failure');
    const report = {
      success: false,
      baseUrl: BASE_URL,
      generatedAt: new Date().toISOString(),
      results,
      error: error?.stack || error?.message || String(error)
    };
    const reportPath = path.join(ARTIFACT_DIR, `fail_${stamp()}.json`);
    await fs.promises.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.error(`[E2E-WEB] FAIL ${reportPath}`);
    console.error(error);
    process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error('[E2E-WEB] Unhandled failure', error);
  process.exit(1);
});
