import { expect, type Page, type Locator } from '@playwright/test';

/**
 * Semantic DOM Helper
 * Provides a higher-level, more readable API for interacting with the MCN Fleet GUI.
 * Follows the priority: Role > TestId > Text.
 */
export class SemanticDom {
  constructor(private page: Page) {}

  async clickButton(label: string | RegExp, options?: { testId?: string; timeout?: number }) {
    let locator: Locator;
    if (options?.testId) {
      locator = this.page.getByTestId(options.testId);
    } else {
      locator = this.page.getByRole('button', { name: label });
    }
    await expect(locator).toBeVisible({ timeout: options?.timeout });
    await locator.click();
  }

  async clickByTestId(testId: string, options?: { timeout?: number }) {
    const locator = this.page.getByTestId(testId);
    await expect(locator).toBeVisible({ timeout: options?.timeout });
    await locator.click();
  }

  async fillInput(testId: string, value: string) {
    const locator = this.page.getByTestId(testId);
    await expect(locator).toBeVisible();
    await locator.fill(value);
  }

  async selectOption(testId: string, value: string) {
    const locator = this.page.getByTestId(testId);
    await expect(locator).toBeVisible();
    await locator.selectOption(value);
  }

  async expectVisible(testId: string, options?: { timeout?: number }) {
    await expect(this.page.getByTestId(testId)).toBeVisible({ timeout: options?.timeout });
  }

  async expectNotVisible(testId: string, options?: { timeout?: number }) {
    await expect(this.page.getByTestId(testId)).not.toBeVisible({ timeout: options?.timeout });
  }

  async expectText(testId: string, text: string | RegExp, options?: { timeout?: number }) {
    await expect(this.page.getByTestId(testId)).toHaveText(text, { timeout: options?.timeout });
  }

  async expectValue(testId: string, value: string | RegExp) {
    await expect(this.page.getByTestId(testId)).toHaveValue(value);
  }

  async expectCountAtLeast(testId: string, count: number) {
    const locators = this.page.getByTestId(testId);
    await expect.poll(async () => await locators.count()).toBeGreaterThanOrEqual(count);
  }

  async waitForState(testId: string, state: 'visible' | 'hidden' | 'attached' | 'detached') {
    await this.page.getByTestId(testId).waitFor({ state });
  }

  async getSummary() {
    return await this.page.evaluate(() => {
      return {
        url: window.location.href,
        title: document.title,
        view: document.querySelector('[data-testid="view-container"] > div')?.getAttribute('data-testid'),
        errorCount: document.querySelectorAll('[data-testid="global-error-banner"]').length,
      };
    });
  }
}
