import { test, expect, type Page } from '@playwright/test';

/**
 * Frontend E2E Tests — MCN Fleet
 * Tests core UI flows: app shell loading, navigation between views,
 * and key component interactions.
 */

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

async function gotoApp(page: Page): Promise<void> {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('app-shell')).toBeVisible();
}

test.describe('Frontend Shell', () => {
  test('loads the app shell with global navigation', async ({ page }) => {
    await gotoApp(page);

    // App shell must render
    const shell = page.getByTestId('app-shell');
    await expect(shell).toBeVisible();

    // Global navigation must have all primary buttons
    const nav = page.getByTestId('global-nav');
    await expect(nav).toBeVisible();

    const navIgnite = page.getByTestId('nav-ignite');
    const navFleet = page.getByTestId('nav-fleet');
    const navPlan = page.getByTestId('nav-plan');
    const navOps = page.getByTestId('nav-ops');

    await expect(navIgnite).toBeVisible();
    await expect(navFleet).toBeVisible();
    await expect(navPlan).toBeVisible();
    await expect(navOps).toBeVisible();
  });

  test('global navigation fits mobile width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page);

    const navBox = await page.getByTestId('global-nav').boundingBox();
    expect(navBox).toBeTruthy();
    expect(navBox!.x).toBeGreaterThanOrEqual(0);
    expect(navBox!.width).toBeLessThanOrEqual(390);
    const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(horizontalOverflow).toBeFalsy();
  });

  test('Ignite view is the default view', async ({ page }) => {
    await gotoApp(page);
    const igniteBtn = page.getByTestId('nav-ignite');
    await expect(igniteBtn).toHaveAttribute('data-active', 'true');
    await expect(igniteBtn).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('Navigation', () => {
  test('switches from Ignite → Fleet → Plan views', async ({ page }) => {
    await gotoApp(page);

    // Start on Ignite
    await expect(page.getByTestId('nav-ignite')).toHaveAttribute('data-active', 'true');

    // Navigate to Fleet
    await page.getByTestId('nav-fleet').click();
    await expect(page.getByTestId('nav-fleet')).toHaveAttribute('data-active', 'true');

    // Navigate to Plan
    await page.getByTestId('nav-plan').click();
    await expect(page.getByTestId('nav-plan')).toHaveAttribute('data-active', 'true');

    // Navigate back to Ignite
    await page.getByTestId('nav-ignite').click();
    await expect(page.getByTestId('nav-ignite')).toHaveAttribute('data-active', 'true');
  });

  test('navigation buttons toggle active state correctly', async ({ page }) => {
    await gotoApp(page);

    // Only Ignite should be active
    await expect(page.getByTestId('nav-ignite')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('nav-fleet')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('nav-plan')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('nav-ops')).toHaveAttribute('aria-pressed', 'false');

    // Click Fleet — only Fleet should be active
    await page.getByTestId('nav-fleet').click();
    await expect(page.getByTestId('nav-fleet')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('nav-ignite')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Stable UI anchors', () => {
  test('exposes Ignite command anchors', async ({ page }) => {
    await gotoApp(page);

    await expect(page.getByTestId('view-ignite')).toBeVisible();
    await expect(page.getByTestId('ignite-control-panel')).toBeVisible();
    await expect(page.getByTestId('ignite-workflow-select')).toBeVisible();
    await expect(page.getByTestId('ignite-content-provider-select')).toBeVisible();
    await expect(page.getByTestId('ignite-model-select')).toBeVisible();
    await expect(page.getByTestId('ignite-schedule-date-input')).toBeVisible();
    await expect(page.getByTestId('ignite-schedule-time-input')).toBeVisible();
    await expect(page.getByTestId('ignite-generate-btn')).toBeVisible();
  });

  test('exposes Publish Plan queue anchors', async ({ page }) => {
    await gotoApp(page);
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.getByTestId('nav-plan').click({ force: true });
      if (await page.getByTestId('nav-plan').getAttribute('data-active').catch(() => null) === 'true') break;
      await page.waitForTimeout(250);
    }

    await expect(page.getByTestId('nav-plan')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('view-plan')).toBeVisible();
    await expect(page.getByTestId('publish-plan-queue')).toBeVisible();
    await expect(page.getByTestId('publish-plan-operations-panel')).toBeVisible();
    await expect(page.getByTestId('publish-plan-ops-next-action')).toBeVisible();
    await expect(page.getByTestId('publish-plan-action-operations-tick')).toBeVisible();
    await expect(page.getByTestId('publish-plan-action-metadata-backfill')).toBeVisible();
    await expect(page.getByTestId('publish-plan-experiment-panel')).toBeVisible();
    const rows = page.getByTestId('publish-plan-row');
    await expect.poll(async () =>
      (await rows.count()) + (await page.getByTestId('publish-plan-empty').count())
    ).toBeGreaterThan(0);
    if (await rows.count()) {
      await expect(page.getByTestId('publish-plan-stage-strip').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-upload-progress').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-telemetry').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-source').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-vph').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-shorts-feed').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-rewatch').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-feedback-studio-confidence').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-stage-learn').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-actions').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-action-generate').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-action-publish').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-action-feedback').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-learning-status').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-learning-confidence').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-learning-window').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-asset-quality').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-experiment').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-growth-compliance').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-ops-learning-waiting')).toBeVisible();
      await expect(page.getByTestId('publish-plan-ops-next-learning-due')).toBeVisible();
      await expect(page.getByTestId('publish-plan-ops-metadata-blocked')).toBeVisible();
      await expect(page.getByTestId('publish-plan-ops-metadata-audit-due')).toBeVisible();
      await expect(page.getByTestId('publish-plan-metadata-contract-status').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-source-gene').first()).toBeVisible();
      await expect(page.getByTestId('publish-plan-cell-gene-fitness').first()).toBeVisible();
      const experimentBars = page.getByTestId('publish-plan-experiment-bars');
      if (await experimentBars.count()) {
        await expect(experimentBars.first()).toBeVisible();
      }
    } else {
      await expect(page.getByTestId('publish-plan-empty')).toBeVisible();
    }
  });

  test('exposes Ops Dashboard anchors', async ({ page }) => {
    await gotoApp(page);
    await page.getByTestId('nav-ops').click({ force: true });

    await expect(page.getByTestId('nav-ops')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('view-ops')).toBeVisible();
    await expect(page.getByTestId('ops-overview')).toBeVisible();
    await expect(page.getByTestId('ops-next-action')).toBeVisible();
    await expect(page.getByTestId('ops-visual-summary')).toBeVisible();
    await expect(page.getByTestId('ops-health-ring')).toBeVisible();
    await expect(page.getByTestId('ops-pipeline-funnel')).toBeVisible();
    await expect(page.getByTestId('ops-metadata-blocked')).toBeVisible();
    await expect(page.getByTestId('ops-metadata-audit-due')).toBeVisible();
    await expect(page.getByTestId('ops-learning-waiting')).toBeVisible();
    await expect(page.getByTestId('ops-next-learning-due')).toBeVisible();
    await expect(page.getByTestId('ops-risk-center')).toBeVisible();
    await expect(page.getByTestId('ops-timeline')).toBeVisible();
    await expect(page.getByTestId('ops-action-run-tick')).toBeVisible();
    await expect.poll(async () =>
      (await page.getByTestId('ops-timeline-row').count()) + (await page.getByTestId('ops-timeline-empty').count())
    ).toBeGreaterThan(0);
    if (await page.getByTestId('ops-risk-card').count()) {
      await expect(page.getByTestId('ops-risk-heatbar').first()).toBeVisible();
    }
    if (await page.getByTestId('ops-timeline-row').count()) {
      await expect(page.getByTestId('ops-timeline-progress').first()).toBeVisible();
    }
  });
});

test.describe('API Connectivity', () => {
  test('fleet status endpoint returns data', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/fleet/status`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
  });

  test('health endpoint is reachable', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/health`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('ok');
  });

  test('publish plan operations endpoints return real dashboard contracts', async ({ request }) => {
    const plan = await request.get(`${BASE_URL}/api/ypp/plan`);
    expect(plan.ok()).toBeTruthy();
    expect((await plan.json()).status).toBe('success');

    const operations = await request.get(`${BASE_URL}/api/ypp/operations`);
    expect(operations.ok()).toBeTruthy();
    const operationsBody = await operations.json();
    expect(operationsBody.status).toBe('success');
    expect(operationsBody.data.nextAction).toEqual(expect.any(String));
    expect(operationsBody.data.metadataAuditDue).toEqual(expect.any(Number));
    expect(operationsBody.data.learningWaiting).toEqual(expect.any(Number));

    const dashboard = await request.get(`${BASE_URL}/api/ypp/operations/dashboard`);
    expect(dashboard.ok()).toBeTruthy();
    const dashboardBody = await dashboard.json();
    expect(dashboardBody.status).toBe('success');
    expect(dashboardBody.data.snapshot.nextAction).toEqual(expect.any(String));
    expect(dashboardBody.data.snapshot.metadataAuditDue).toEqual(expect.any(Number));
    expect(dashboardBody.data.snapshot.learningWaiting).toEqual(expect.any(Number));
    expect(Array.isArray(dashboardBody.data.riskBuckets)).toBeTruthy();
    expect(Array.isArray(dashboardBody.data.timelines)).toBeTruthy();

    const metadataBackfill = await request.post(`${BASE_URL}/api/ypp/metadata/backfill`, { data: { limit: 5, dryRun: true } });
    expect(metadataBackfill.ok()).toBeTruthy();
    const metadataBody = await metadataBackfill.json();
    expect(metadataBody.status).toBe('success');
    expect(metadataBody.data.dryRun).toBe(true);
    expect(metadataBody.data.scanned).toEqual(expect.any(Number));
  });
});
