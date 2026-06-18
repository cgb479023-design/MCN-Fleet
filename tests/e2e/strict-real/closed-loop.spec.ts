import { test, expect, type Page, type APIRequestContext } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

/**
 * Reusable navigation helpers — matched against frontend.spec.ts patterns
 */
async function gotoApp(page: Page): Promise<void> {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('app-shell')).toBeVisible();
}

async function navigateToIgnite(page: Page): Promise<void> {
  await page.getByTestId('nav-ignite').click();
  await expect(page.getByTestId('nav-ignite')).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('view-ignite')).toBeVisible();
}

async function navigateToPlanQueue(page: Page): Promise<void> {
  await page.getByTestId('nav-plan').click();
  await expect(page.getByTestId('nav-plan')).toHaveAttribute('data-active', 'true');
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('view-plan')).toBeVisible({ timeout: 15000 });
}

/**
 * Strict-Real end-to-end configuration
 */
const STRICT_REAL_TIMEOUT = 720_000;
const PUBLISH_WAIT_TIMEOUT = 900_000;
const POLL_INTERVAL = 1500;

interface StrictRealContext {
  planId?: string;
  videoUrl?: string;
  authProof?: string;
  generationTimestamp?: number;
  publishTimestamp?: number;
  cleanupNeeded: boolean;
}

let strictContext: StrictRealContext = { cleanupNeeded: false };

function cleanupContext(): void {
  strictContext = { cleanupNeeded: false };
}

/**
 * Waits for a plan to reach 'published' or 'complete' state
 */
async function waitForPublishComplete(page: Page, planId: string): Promise<boolean> {
  const startTime = Date.now();
  while (Date.now() - startTime < PUBLISH_WAIT_TIMEOUT) {
    // Check generate stage first
    const genEl = page.getByTestId(`publish-plan-stage-${planId}-generate`);
    const genText = await genEl.textContent().catch(() => '');
    if (genText.toUpperCase().includes('FAILED')) {
      throw new Error(`Plan ${planId} generation failed: ${genText}`);
    }

    // Check publish stage
    const stageEl = page.getByTestId(`publish-plan-stage-${planId}-publish`);
    const stage = await stageEl.textContent().catch(() => null);
    if (stage?.toUpperCase().includes('COMPLETE')) return true;
    if (stage?.toUpperCase().includes('FAILED')) {
      throw new Error(`Plan ${planId} publish failed: ${stage}`);
    }
    await page.waitForTimeout(POLL_INTERVAL);
  }
  return false;
}

/**
 * Verifies a video is publicly accessible with proper content-type
 */
async function verifyPublicVideo(videoUrl: string, page: Page | APIRequestContext): Promise<void> {
  const request = 'request' in page ? page.request : page;
  const response = await request.get(videoUrl);
  expect(response.ok(), `Video URL ${videoUrl} returned ${response.status()}`).toBeTruthy();
  const contentType = response.headers()['content-type'] ?? '';
  expect(contentType, `Expected video content-type, got ${contentType}`).toMatch(/^video\//);
  expect(parseInt(response.headers()['content-length'] ?? '0', 10)).toBeGreaterThan(1000);
}

/**
 * Verifies authorization proof exists and is properly signed
 */
async function checkAuthorizationProof(page: Page, planId: string): Promise<void> {
  const proofEl = page.getByTestId(`publish-plan-metadata-provenance-${planId}`);
  await expect(proofEl).toBeVisible({ timeout: 10000 });
  const proof = await proofEl.textContent();
  expect(proof).toBeTruthy();
  expect(proof).toContain('signature');
  expect(proof).toMatch(/^[a-zA-Z0-9+/=]{64,}$/);

  const authTimestampEl = page.getByTestId(`publish-plan-metadata-auth-timestamp-${planId}`);
  const authTimestamp = await authTimestampEl.textContent();
  expect(authTimestamp).toBeTruthy();
  const ts = parseInt(authTimestamp ?? '0', 10);
  expect(ts).toBeGreaterThan(Date.now() - 3600000);
}

/**
 * Asserts no fallback/mock/demo artifacts are present
 */
async function assertNoFallbackArtifacts(page: Page): Promise<void> {
  const fallbackIndicators = [
    'fallback', 'synthetic', 'demo', 'lorem ipsum',
    'dummy data', 'default asset'
  ];
  const pageContent = await page.innerText('body').catch(() => '');
  for (const indicator of fallbackIndicators) {
    expect(pageContent.toLowerCase(), `Found fallback indicator: ${indicator}`)
      .not.toContain(indicator);
  }

  const skeletonElements = await page.getByTestId('skeleton-loader').count().catch(() => 0);
  expect(skeletonElements, 'Found skeleton loader elements').toBe(0);

  const mockElements = await page.getByTestId(/mock|demo|sample/i).count().catch(() => 0);
  expect(mockElements, 'Found mock/demo/sample testdata elements').toBe(0);
}

test.describe.configure({ mode: 'serial', timeout: STRICT_REAL_TIMEOUT });

test.describe('Strict-Real Closed-Loop Verification', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    cleanupContext();
    strictContext.cleanupNeeded = true;
    strictContext.generationTimestamp = Date.now();
    await testInfo.attach('test-start', { body: `Starting strict-real test: ${testInfo.title}` });
  });

  test.afterEach(async ({ page }, testInfo) => {
    await testInfo.attach('post-test-validation', { body: `Status: ${testInfo.status}` });
    if (testInfo.status === 'failed' && strictContext.cleanupNeeded) {
      try {
        if (strictContext.planId) {
          await page.request.delete(`${BASE_URL}/api/ypp/plan/${strictContext.planId}`).catch(() => {});
        }
      } catch (e) {
        await testInfo.attach('cleanup-error', { body: String(e) });
      }
    }
    await assertNoFallbackArtifacts(page);
    cleanupContext();
  });

  test('full flow: generate → upload → publish → verify', async ({ page }, testInfo) => {
    await testInfo.attach('phase-1-generate', { body: 'Phase 1: Generating strict-real plan' });
    await gotoApp(page);
    await navigateToIgnite(page);

    await expect(page.getByTestId('ignite-control-panel')).toBeVisible();
    await expect(page.getByTestId('ignite-workflow-select')).toBeVisible();
    await expect(page.getByTestId('ignite-content-provider-select')).toBeVisible();
    await expect(page.getByTestId('ignite-model-select')).toBeVisible();
    await expect(page.getByTestId('ignite-generate-btn')).toBeVisible();

    await page.getByTestId('ignite-workflow-select').selectOption('youtube-short');
    await page.getByTestId('ignite-content-provider-select').selectOption('strict-real');
    await page.getByTestId('ignite-model-select').selectOption('primary');
    await page.getByTestId('ignite-schedule-date-input').fill(new Date().toISOString().split('T')[0]);
    await page.getByTestId('ignite-schedule-time-input').fill('12:00');

    const [planResponse] = await Promise.all([
      page.waitForResponse(resp =>
        (resp.url().includes('/api/ypp/generate') || resp.url().includes('/api/ypp/plan')) &&
        (resp.request().method() === 'POST' || resp.request().method() === 'PUT') &&
        (resp.status() === 200 || resp.status() === 201)
      ),
      page.getByTestId('ignite-generate-btn').click()
    ]);

    const planData = await planResponse.json();
    strictContext.planId = planData.data?.plan_id ?? planData.data?.id ?? planData.id ?? planData.planId;
    expect(strictContext.planId, 'Plan ID must be returned from generation').toBeTruthy();
    await testInfo.attach('plan-id', { body: strictContext.planId });

    await testInfo.attach('phase-2-wait-publish', { body: 'Phase 2: Waiting for publish completion' });
    await navigateToPlanQueue(page);

    const publishPromise = waitForPublishComplete(page, strictContext.planId);
    const publishTimeout = new Promise<boolean>((_, reject) =>
      setTimeout(() => reject(new Error(`Publish timeout after ${PUBLISH_WAIT_TIMEOUT / 1000}s`)), PUBLISH_WAIT_TIMEOUT)
    );

    const publishComplete = await Promise.race([publishPromise, publishTimeout]);
    expect(publishComplete, 'Publish should complete before timeout').toBe(true);
    strictContext.publishTimestamp = Date.now();

    await testInfo.attach('phase-3-verify-video', { body: 'Phase 3: Verifying public video' });
    await page.getByTestId('nav-plan').click();
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('view-plan')).toBeVisible({ timeout: 15000 });
    const videoLink = page.getByTestId(`publish-plan-video-url-${strictContext.planId}`);
    await expect(videoLink).toBeVisible({ timeout: 10000 });
    strictContext.videoUrl = await videoLink.getAttribute('href');
    expect(strictContext.videoUrl, 'Video URL must be present').toBeTruthy();
    expect(strictContext.videoUrl).toMatch(/^https?:\/\//);
    await verifyPublicVideo(strictContext.videoUrl, page);

    await testInfo.attach('phase-4-auth-check', { body: 'Phase 4: Checking authorization proof' });
    await checkAuthorizationProof(page, strictContext.planId);

    await assertNoFallbackArtifacts(page);
    await testInfo.attach('validation-complete', { body: 'All strict-real assertions passed' });
  });

  test('plan appears in Plan queue with real metadata', async ({ page }, testInfo) => {
    await gotoApp(page);
    await navigateToPlanQueue(page);

    const planRows = page.getByTestId('publish-plan-row');
    const rowCount = await planRows.count();
    expect(rowCount, 'Plan queue must contain at least one row').toBeGreaterThan(0);

    for (let i = 0; i < Math.min(rowCount, 3); i++) {
      const row = planRows.nth(i);
      const stageEl = row.getByTestId('publish-plan-stage-strip');
      await expect(stageEl).toBeVisible();
      const stage = await stageEl.textContent();
      expect(['draft', 'generating', 'pending', 'publishing', 'published', 'complete'])
        .toContain(stage?.toLowerCase().trim());

      const metadataStatus = row.getByTestId('publish-plan-metadata-contract-status');
      await expect(metadataStatus).toBeVisible();
      const statusText = await metadataStatus.textContent();
      expect(statusText?.toLowerCase()).not.toContain('error');
    }

    await assertNoFallbackArtifacts(page);
  });

  test('Ops Dashboard reflects real plan state', async ({ page }, testInfo) => {
    await gotoApp(page);
    await page.getByTestId('nav-ops').click();
    await expect(page.getByTestId('nav-ops')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('view-ops')).toBeVisible();

    const nextAction = page.getByTestId('ops-next-action');
    await expect(nextAction).toBeVisible();
    const nextActionText = await nextAction.textContent();
    expect(nextActionText).toBeTruthy();
    expect(nextActionText).not.toMatch(/todo|sample|example|placeholder/i);

    const healthRing = page.getByTestId('ops-health-ring');
    await expect(healthRing).toBeVisible();
    const healthValue = await healthRing.getAttribute('data-health-value');
    expect(healthValue).toBeTruthy();
    const healthNum = parseFloat(healthValue ?? '0');
    expect(healthNum).toBeGreaterThanOrEqual(0);
    expect(healthNum).toBeLessThanOrEqual(100);

    await expect(page.getByTestId('ops-pipeline-funnel')).toBeVisible();
    await assertNoFallbackArtifacts(page);
  });

  test('generation uses strict-real source only — no fallback', async ({ page }, testInfo) => {
    await gotoApp(page);
    await navigateToIgnite(page);

    const providerSelect = page.getByTestId('ignite-content-provider-select');
    await expect(providerSelect).toBeVisible();

    const strictRealOption = providerSelect.locator('option[value="strict-real"]');
    await expect(strictRealOption).toHaveCount(1);

    await page.getByTestId('ignite-content-provider-select').selectOption('strict-real');
    await assertNoFallbackArtifacts(page);
  });

  test('closed-loop verification endpoint validates end-to-end proof', async ({ request }, testInfo) => {
    await testInfo.attach('phase-5-verification-bridge', { body: 'Phase 5: Verifying via /api/e2e/verify-closed-loop' });

    // Step 1: Verify the batch verification endpoint is accessible
    const batchResp = await request.get(`${BASE_URL}/api/e2e/verify-closed-loop`);
    expect(batchResp.ok(), 'Batch verification endpoint should be reachable').toBeTruthy();
    const batch = await batchResp.json();
    expect(batch.status).toBe('success');
    expect(batch.data).toBeDefined();
    expect(typeof batch.data.overallStatus).toBe('string');
    expect(typeof batch.data.totalPlans).toBe('number');

    // Step 2: If we have a planId from strictContext, verify it individually
    if (strictContext.planId) {
      const resp = await request.get(`${BASE_URL}/api/e2e/verify-closed-loop/${strictContext.planId}`);
      expect(resp.ok(), `Verification endpoint for plan ${strictContext.planId} should be reachable`).toBeTruthy();
      const body = await resp.json();
      expect(body.status).toBe('success');
      expect(body.data).toBeDefined();

      const verification = body.data.verification;
      expect(verification, 'Verification object should exist').toBeDefined();
      expect(verification.publishedOnYouTube, 'Plan should be published on YouTube').toBe(true);
      expect(verification.noFallbackArtifacts, 'Plan should have no fallback artifacts').toBe(true);
      expect(verification.learningCompleted, 'Plan learning should be completed').toBe(true);
      expect(verification.videoUrlIsRealYoutube, 'Plan video URL should be real YouTube').toBe(true);

      await testInfo.attach('verification-bridge-result', { body: JSON.stringify(body.data, null, 2) });
    }
  });
});

test.describe('Strict-Real Helpers Export', () => {
  test('helpers are exportable and typed', async () => {
    expect(typeof waitForPublishComplete).toBe('function');
    expect(typeof verifyPublicVideo).toBe('function');
    expect(typeof checkAuthorizationProof).toBe('function');
    expect(typeof assertNoFallbackArtifacts).toBe('function');
    expect(typeof cleanupContext).toBe('function');
    expect(typeof gotoApp).toBe('function');
    expect(typeof navigateToIgnite).toBe('function');
    expect(typeof navigateToPlanQueue).toBe('function');
  });
});

export {
  waitForPublishComplete,
  verifyPublicVideo,
  checkAuthorizationProof,
  assertNoFallbackArtifacts,
  cleanupContext,
  gotoApp,
  navigateToIgnite,
  navigateToPlanQueue
};
