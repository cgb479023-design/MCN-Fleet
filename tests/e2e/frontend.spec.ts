import { test, expect, type Page } from '@playwright/test';
import { SemanticDom } from './helpers/semanticDom';

/**
 * Frontend E2E Tests — MCN Fleet
 * Tests core UI flows: app shell loading, navigation between views,
 * and key component interactions.
 */

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

test.describe('Frontend Shell', () => {
  let dom: SemanticDom;

  test.beforeEach(async ({ page }) => {
    dom = new SemanticDom(page);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  });

  test('loads the app shell with global navigation', async () => {
    await dom.expectVisible('app-shell');
    await dom.expectVisible('global-nav');
    await dom.expectVisible('nav-ignite');
    await dom.expectVisible('nav-fleet');
    await dom.expectVisible('nav-plan');
    await dom.expectVisible('nav-ops');
  });

  test('Ignite view is the default view', async ({ page }) => {
    const igniteBtn = page.getByTestId('nav-ignite');
    await expect(igniteBtn).toHaveAttribute('data-active', 'true');
    await expect(igniteBtn).toHaveAttribute('aria-pressed', 'true');
    await dom.expectVisible('view-ignite');
  });
});

test.describe('Navigation', () => {
  let dom: SemanticDom;

  test.beforeEach(async ({ page }) => {
    dom = new SemanticDom(page);
    await page.goto(BASE_URL);
  });

  test('switches from Ignite → Fleet → Plan views', async () => {
    // Start on Ignite
    await dom.expectVisible('view-ignite');

    // Navigate to Fleet
    await dom.clickByTestId('nav-fleet');
    await dom.expectVisible('view-fleet');

    // Navigate to Plan
    await dom.clickByTestId('nav-plan');
    await dom.expectVisible('view-plan');

    // Navigate back to Ignite
    await dom.clickByTestId('nav-ignite');
    await dom.expectVisible('view-ignite');
  });
});

test.describe('Ignite Panel Features', () => {
  let dom: SemanticDom;

  test.beforeEach(async ({ page }) => {
    dom = new SemanticDom(page);
    await page.goto(BASE_URL);
    await dom.clickByTestId('nav-ignite');
  });

  test('exposes Ignite command anchors', async () => {
    await dom.expectVisible('ignite-control-panel');
    await dom.expectVisible('ignite-workflow-select');
    await dom.expectVisible('ignite-content-provider-select');
    await dom.expectVisible('ignite-model-select');
    await dom.expectVisible('ignite-generate-btn');
    await dom.expectVisible('ignite-core-status');
  });

  test('handles core resuscitation flow', async ({ page }) => {
    // This test assumes we can mock the status or the backend returns DEAD
    // Since we are in a real environment, we check if the button exists if status is DEAD
    const status = await page.getByTestId('ignite-core-status').textContent();
    if (status?.includes('DEAD')) {
      await dom.expectVisible('ignite-resuscitate-btn');
      await dom.clickByTestId('ignite-resuscitate-btn');
      await dom.expectText('ignite-core-status', /REBOOTING|ONLINE/);
    } else {
      await dom.expectText('ignite-core-status', /ONLINE/);
      await dom.expectNotVisible('ignite-resuscitate-btn');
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
});
