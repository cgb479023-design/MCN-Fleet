import fs from 'fs';
import path from 'path';
import type { Locator, Page } from 'playwright';
import { SysLogService } from '../services/sysLogService';

export type SemanticDomStrategy =
  | { kind: 'role'; role: string; name: RegExp }
  | { kind: 'label'; name: RegExp }
  | { kind: 'text'; text: RegExp }
  | { kind: 'css'; selector: string };

interface SemanticDomOptions {
  moduleName: string;
  maxRetries?: number;
}

export class SemanticDomIntrospector {
  private readonly page: Page;
  private readonly moduleName: string;
  private readonly maxRetries: number;

  constructor(page: Page, options: SemanticDomOptions) {
    this.page = page;
    this.moduleName = options.moduleName;
    this.maxRetries = options.maxRetries ?? 3;
  }

  public async waitVisible(intent: string, strategies: SemanticDomStrategy[]) {
    await this.tryWithIntrospection(intent, strategies, async (locator) => {
      await locator.first().waitFor({ state: 'visible', timeout: 8000 });
    });
  }

  public async click(intent: string, strategies: SemanticDomStrategy[]) {
    await this.tryWithIntrospection(intent, strategies, async (locator) => {
      const target = locator.first();
      await target.waitFor({ state: 'visible', timeout: 8000 });
      await target.click({ timeout: 8000 });
    });
  }

  public async fill(
    intent: string,
    value: string,
    strategies: SemanticDomStrategy[],
    postFillEnter: boolean = false
  ) {
    await this.tryWithIntrospection(intent, strategies, async (locator) => {
      const target = locator.first();
      await target.waitFor({ state: 'visible', timeout: 8000 });
      const editableKind = await target.evaluate((node) => {
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea') return 'native';
        if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return 'contenteditable';
        return 'other';
      });

      if (editableKind === 'native') {
        await target.fill('');
        await target.type(value, { delay: 30 });
      } else if (editableKind === 'contenteditable') {
        await target.click({ timeout: 8000 });
        await this.page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => {});
        await this.page.keyboard.press('Backspace').catch(() => {});
        await target.type(value, { delay: 30 });
      } else {
        await target.click({ timeout: 8000 });
        await target.type(value, { delay: 30 });
      }
      if (postFillEnter) await this.page.keyboard.press('Enter');
    });
  }

  private async tryWithIntrospection(
    intent: string,
    strategies: SemanticDomStrategy[],
    action: (locator: Locator) => Promise<void>
  ) {
    let lastError: any = null;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      for (const strategy of strategies) {
        try {
          const locator = this.resolveLocator(strategy);
          await action(locator);
          return;
        } catch (error: any) {
          lastError = error;
        }
      }
      await this.page.waitForTimeout(1000 + attempt * 500);
    }

    await this.captureDiagnostics(intent.replace(/\s+/g, '_'));
    throw new Error(`[${this.moduleName}] semantic action failed for ${intent}: ${lastError?.message || lastError}`);
  }

  private resolveLocator(strategy: SemanticDomStrategy): Locator {
    switch (strategy.kind) {
      case 'role':
        return this.page.getByRole(strategy.role as any, { name: strategy.name });
      case 'label':
        return this.page.getByLabel(strategy.name);
      case 'text':
        return this.page.getByText(strategy.text, { exact: false });
      case 'css':
        return this.page.locator(strategy.selector);
      default:
        return this.page.locator('body');
    }
  }

  private async captureDiagnostics(intent: string) {
    const stamp = Date.now();
    const outDir = path.join(process.cwd(), '.runtime', 'semantic-dom');
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    try {
      const screenshotPath = path.join(outDir, `${this.moduleName}_${intent}_${stamp}.png`);
      await this.page.screenshot({ path: screenshotPath, fullPage: true });
      SysLogService.info(`[${this.moduleName}] semantic snapshot: ${screenshotPath}`);
    } catch (error: any) {
      SysLogService.warn(`[${this.moduleName}] semantic screenshot capture failed: ${error.message}`);
    }

    try {
      const textPath = path.join(outDir, `${this.moduleName}_${intent}_${stamp}.txt`);
      const textDump = await this.page.evaluate(() => document.body?.innerText?.slice(0, 10000) || '');
      fs.writeFileSync(textPath, textDump, 'utf8');
      SysLogService.info(`[${this.moduleName}] semantic DOM text: ${textPath}`);
    } catch (error: any) {
      SysLogService.warn(`[${this.moduleName}] semantic DOM dump failed: ${error.message}`);
    }
  }
}
