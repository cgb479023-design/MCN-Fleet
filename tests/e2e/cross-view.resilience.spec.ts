import { test, expect } from '@playwright/test';
import { SemanticDom } from './helpers/semanticDom';

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

test.describe('Cross-View Resilience Verification', () => {
  let dom: SemanticDom;

  test.beforeEach(async ({ page }) => {
    dom = new SemanticDom(page);
    await page.goto(BASE_URL);
  });

  test('navigates during plan generation without crashing', async ({ page }) => {
    await dom.clickByTestId('nav-ignite');
    await dom.expectVisible('view-ignite');

    // Trigger generation (don't wait for completion)
    await dom.clickByTestId('ignite-generate-btn');
    
    // Immediately navigate away
    await dom.clickByTestId('nav-fleet');
    await dom.expectVisible('view-fleet');
    
    await dom.clickByTestId('nav-plan');
    await dom.expectVisible('view-plan');
    
    // Return to ignite
    await dom.clickByTestId('nav-ignite');
    await dom.expectVisible('view-ignite');

    // Verify no global error banner appeared due to the navigation
    await dom.expectNotVisible('global-error-banner');
  });

  test('retains state when switching views', async () => {
    await dom.clickByTestId('nav-ignite');
    await dom.selectOption('ignite-workflow-select', 'legacy');
    
    await dom.clickByTestId('nav-fleet');
    await dom.expectVisible('view-fleet');
    
    await dom.clickByTestId('nav-ignite');
    await dom.expectValue('ignite-workflow-select', 'legacy');
  });

  test('handles lazy loading fallbacks gracefully', async ({ page }) => {
    // Navigate fast
    await dom.clickByTestId('nav-plan');
    await dom.clickByTestId('nav-fleet');
    await dom.clickByTestId('nav-ops');
    await dom.clickByTestId('nav-ignite');
    
    await dom.expectVisible('view-ignite');
    await dom.expectNotVisible('app-suspense-fallback');
  });
});
