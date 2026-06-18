import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from '../services/sysLogService';
import { AutoRepair } from './AutoRepair';
import { CircuitBreaker } from '../services/circuitBreaker';
import { SovereigntyGate } from '../services/SovereigntyGate';
import { StealthProfile } from './StealthProfile';
import { ProxyPool } from './ProxyPool';
import { HumanJitter } from '../services/HumanJitter';

export interface UploadResult {
  youtubeUrl: string;
  youtubeVideoId: string;
}

export interface UploadMetadata {
  tags?: string[];
  playlists?: string[];
  alteredContent?: 'YES' | 'NO';
  scheduledAtUtc?: string | null;
  strictMetadata?: boolean;
}

interface MetadataApplicationResult {
  tagsApplied: boolean | null;
  missingPlaylists: string[];
  alteredContent: 'clicked' | 'missing_section' | 'not_requested';
}

export type UploadProgressCallback = (progress: number, statusText: string) => void;

export class MatrixUploader {
  private static readonly ADVANCED_METADATA_SIGNAL_PATTERN = /tags?\b|playlists?\b|altered content|how your content was made|synthetic content|\bai use\b|was ai used/i;
  private static readonly ALTERED_CONTENT_SIGNAL_PATTERN = /altered content|synthetic content|how your content was made|ai-generated|ai generated|\bai use\b|was ai used/i;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private readonly profileId: string;
  private readonly userDataDir: string;
  private autoRepair: AutoRepair;
  private circuitBreaker = new CircuitBreaker();
  private static proxyPool = new ProxyPool();

  constructor(profileId: string) {
    this.profileId = profileId;
    this.userDataDir = path.join(process.cwd(), '.playwright-fleet', `profile_${profileId}`);
    this.autoRepair = new AutoRepair();
  }

  private deepCleanupLockedFiles(dir: string) {
    if (!fs.existsSync(dir)) return;
    const skipNames = new Set([
      'LOCK',
      'SingletonCookie',
      'SingletonLock',
      'SingletonSocket',
      'parent.lock',
      'lock',
      '.parentlock'
    ]);

    try {
      const items = fs.readdirSync(dir);
      for (const item of items) {
        const fullPath = path.join(dir, item);
        if (skipNames.has(item)) {
          try {
            if (fs.statSync(fullPath).isDirectory()) {
              fs.rmSync(fullPath, { recursive: true, force: true });
            } else {
              fs.unlinkSync(fullPath);
            }
          } catch {
            // Locked
          }
        } else if (fs.statSync(fullPath).isDirectory()) {
          this.deepCleanupLockedFiles(fullPath);
        }
      }
    } catch {
      // Ignore
    }
  }

  private async init(): Promise<void> {
    if (this.context && this.page) return;
    
    // Aggressive cleanup before init
    this.deepCleanupLockedFiles(this.userDataDir);
    if (!fs.existsSync(this.userDataDir)) fs.mkdirSync(this.userDataDir, { recursive: true });

    const fingerprint = StealthProfile.generate(this.profileId);
    const proxy = MatrixUploader.proxyPool.getPlaywrightProxy(this.profileId);
    const isKaren = this.profileId === 'KAREN_AI';

    const launchOptions: any = {
      headless: this.isHeadlessMode(),
      args: ['--mute-audio', '--no-sandbox', '--disable-blink-features=AutomationControlled'],
    };
    if (proxy) launchOptions.proxy = proxy;

    if (isKaren) {
      launchOptions.viewport = { width: 1280, height: 800 };
      launchOptions.userAgent = fingerprint.userAgent;
      launchOptions.locale = fingerprint.locale;
      launchOptions.timezoneId = fingerprint.timezone;
    } else {
      launchOptions.viewport = fingerprint.viewport;
      launchOptions.userAgent = fingerprint.userAgent;
      launchOptions.locale = fingerprint.locale;
      launchOptions.timezoneId = fingerprint.timezone;
    }

    this.context = await chromium.launchPersistentContext(this.userDataDir, launchOptions);
    
    // Cookie Injection
    const profileCookiesPath = path.join(process.cwd(), '.playwright-fleet', `cookies_${this.profileId.toLowerCase()}.json`);
    const globalCookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
    
    let injectedPath = '';
    if (fs.existsSync(profileCookiesPath)) {
      injectedPath = profileCookiesPath;
    } else if (fs.existsSync(globalCookiesPath)) {
      injectedPath = globalCookiesPath;
    }

    if (injectedPath) {
      SysLogService.info(`[MatrixUploader] Injecting session cookies from ${path.basename(injectedPath)}...`);
      try {
        const cookies = JSON.parse(fs.readFileSync(injectedPath, 'utf-8'));
        await this.context.addCookies(cookies);
      } catch (err: any) {
        SysLogService.warn(`[MatrixUploader] Cookie injection failed: ${err.message}`);
      }
    }

    if (!isKaren) {
      await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
    }
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(60000);
  }

  public async uploadAndIgnite(
    filePath: string,
    channelLogicId: string,
    title: string,
    description: string,
    comment: string,
    scheduledDate?: string,
    scheduledTime?: string,
    onProgress?: UploadProgressCallback,
    metadata: UploadMetadata = {},
  ): Promise<UploadResult> {
    try {
      return await this.circuitBreaker.execute(async () => {
        if (!this.context || !this.page) await this.init();
        const result = await this.uploadVideo(filePath, title, description, scheduledDate, scheduledTime, onProgress, metadata);
        SysLogService.info(`[MatrixUploader] Upload completed for ${channelLogicId}: ${result.youtubeUrl}`);
        return result;
      });
    } catch (error: any) {
      if (error?.message === 'Circuit Breaker is OPEN') {
        throw new Error('Circuit Breaker is OPEN for MatrixUploader');
      }
      throw error;
    }
  }

  private async uploadVideo(
    filePath: string,
    title: string,
    description: string,
    scheduledDate?: string,
    scheduledTime?: string,
    onProgress?: UploadProgressCallback,
    metadata: UploadMetadata = {},
  ): Promise<UploadResult> {
    if (!this.page) throw new Error('Page not initialized');
    if (!fs.existsSync(filePath)) throw new Error(`Asset file not found: ${filePath}`);

    try {
      await this.page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 90000 });
      await this.page.waitForTimeout(3000);
      await this.dismissUnsupportedBrowserInterstitial();
      await this.checkAccountVerification(); // Initial check
      await HumanJitter.randomDelay(2000, 5000);
      await this.assertStudioAuthorized('studio home');

      const channelId = await this.page.evaluate(() => {
        const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
        return match ? match[1] : null;
      });

      const uploadUrl = channelId
        ? `https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`
        : 'https://studio.youtube.com/videos/upload?d=ud';
      await this.page.goto(uploadUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await this.page.waitForTimeout(3000);
      await this.dismissUnsupportedBrowserInterstitial();
      await this.checkAccountVerification(); // Check on upload page
      await HumanJitter.randomDelay(1500, 4000);
      await this.assertStudioAuthorized('upload page');

      await this.ensureUploadChannelSelected();
      await this.attachUploadFile(filePath);

      await this.waitForUploadComplete(onProgress);
      await this.checkAccountVerification(); // Check after upload

      // Wait for Creator Studio Details form fields to be visible
      await this.page.waitForSelector('#textbox, textarea, [contenteditable="true"]', { state: 'visible', timeout: 30000 }).catch(() => undefined);

      await this.applyDetailsTextField('title', title);
      await this.applyDetailsTextField('description', description);

      await this.assertStudioAuthorized('before metadata');
      await this.applyShortsMetadata(metadata);
      await this.checkAccountVerification(); // Check after metadata
      await this.assertStudioAuthorized('after metadata');

      await this.page.evaluate(() => {
        const radio = document.querySelector('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]') as HTMLElement | null;
        if (radio) radio.click();
      });

    for (let i = 0; i < 3; i += 1) {
      await this.page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('#next-button')).find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled')) as HTMLElement | undefined;
        if (btn) btn.click();
      });
      await HumanJitter.randomDelay(1200, 3000);
    }

    const scheduleInput = this.resolveScheduleInput(scheduledDate, scheduledTime, metadata.scheduledAtUtc);
    if (scheduleInput) {
      await HumanJitter.jitterMouse(this.page, 'tp-yt-paper-radio-button[name="SCHEDULE"], ytcp-radio-button[name="SCHEDULE"], #schedule-radio-button');
      await this.page.evaluate(([date, time]) => {
        const scheduleRadio = document.querySelector('tp-yt-paper-radio-button[name="SCHEDULE"], ytcp-radio-button[name="SCHEDULE"], #schedule-radio-button') as HTMLElement | null;
        const elements = Array.from(document.querySelectorAll('tp-yt-paper-radio-button, ytcp-button, button, div, span')) as HTMLElement[];
        const scheduleTextTarget = elements.find((element) => /^Schedule\b/i.test((element.textContent || '').replace(/\s+/g, ' ').trim()));
        (scheduleRadio || scheduleTextTarget)?.click();
        const scheduleSection = elements.find((element) => /^Schedule Select a date/i.test((element.textContent || '').replace(/\s+/g, ' ').trim()))
          || elements.find((element) => /^Schedule$/i.test((element.textContent || '').replace(/\s+/g, ' ').trim()));
        scheduleSection?.click();

        setTimeout(() => {
          const dateInput = document.querySelector('#datepicker-trigger input, input[aria-label*="Date" i], input[placeholder*="Date" i]') as HTMLInputElement | null;
          if (dateInput) {
            dateInput.focus();
            dateInput.value = String(date);
            dateInput.dispatchEvent(new Event('input', { bubbles: true }));
            dateInput.dispatchEvent(new Event('change', { bubbles: true }));
            dateInput.blur();
          }
          const timeInput = document.querySelector('#time-of-day-trigger input, input[aria-label*="Time" i], input[placeholder*="Time" i]') as HTMLInputElement | null;
          if (timeInput) {
            timeInput.focus();
            timeInput.value = String(time);
            timeInput.dispatchEvent(new Event('input', { bubbles: true }));
            timeInput.dispatchEvent(new Event('change', { bubbles: true }));
            timeInput.blur();
          }
        }, 1000);
      }, [scheduleInput.scheduledDate, scheduleInput.scheduledTime]);
      await this.page.waitForTimeout(3000);
      await HumanJitter.randomDelay(2000, 5000);
    }

    await this.waitForStudioChecksReady();

    const prePublishUrl = await this.extractVideoUrl();
    await SovereigntyGate.validateIPEPulse(this.page);

    await this.clickFinalStudioAction();
    await this.page.waitForTimeout(3000);

    const publishAnywayBtn = this.page.getByRole('button', { name: /publish anyway|仍要发布|仍然发布|继续发布/i }).first();
    if (await publishAnywayBtn.count()) {
      if (process.env.ALLOW_YOUTUBE_PUBLISH_ANYWAY !== 'true') {
        throw new Error('Studio content-check dialog requires manual review before publish.');
      }
      await HumanJitter.jitterMouse(this.page, 'button:has-text("Publish anyway"), button:has-text("仍要发布")');
      await publishAnywayBtn.click();
      await this.page.waitForTimeout(5000);
    }

    await this.page.waitForTimeout(5000);
    const youtubeUrl = (await this.waitForVideoUrlAfterPublish()) || prePublishUrl;
    const youtubeVideoId = this.parseVideoId(youtubeUrl);
    if (!youtubeUrl || !youtubeVideoId) {
      await this.captureUploadDebug('final-url-missing');
      throw new Error('Failed to extract final youtubeUrl/youtubeVideoId after Studio publish.');
    }

    return { youtubeUrl, youtubeVideoId };
    } catch (err: any) {
      await this.captureUploadDebug('exception-catch');
      SysLogService.error(`[MatrixUploader] Upload sequence failed: ${err.message}`);
      throw err;
    }
  }

  private async ensureUploadChannelSelected(): Promise<void> {
    if (!this.page) return;

    const alreadyHasFileInput = await this.page.evaluate(() => Boolean(document.querySelector('input[type="file"]'))).catch(() => false);
    if (alreadyHasFileInput) return;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const clicked = await this.page.evaluate(() => {
        const isVisible = (el: Element) => {
          const box = (el as HTMLElement).getBoundingClientRect?.();
          return !!box && box.width > 0 && box.height > 0 && (el as HTMLElement).offsetParent !== null;
        };

        const nodes = Array.from(document.querySelectorAll('button,[role="combobox"],tp-yt-paper-dropdown-menu,ytcp-select')) as HTMLElement[];
        const target = nodes.find((node) => {
          if (!isVisible(node)) return false;
          const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
          if (!text) return false;
          if (/^select$/i.test(text)) return true;
          return /select channel|choose channel|channel/i.test(text);
        });
        target?.click();
        return Boolean(target);
      }).catch(() => false);

      if (clicked) {
        await this.page.waitForTimeout(800);
        await this.page.evaluate(() => {
          const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
          const items = Array.from(document.querySelectorAll('tp-yt-paper-item, ytcp-ve, ytcp-text-menu, [role="option"], li')) as HTMLElement[];
          const option = items.find((item) => {
            const text = normalize(item.innerText || item.textContent || '');
            return text.length > 0 && !/^select$/i.test(text);
          });
          option?.click();
        }).catch(() => undefined);
        await this.page.waitForTimeout(1200);
      }

      const hasFileInput = await this.page.evaluate(() => Boolean(document.querySelector('input[type="file"]'))).catch(() => false);
      if (hasFileInput) return;
      await this.page.waitForTimeout(1200);
    }
  }

  private async attachUploadFile(filePath: string): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const uploadUrl = this.page.url();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.ensureUploadChannelSelected();
      const fileInput = await this.page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 120000 });
      await HumanJitter.jitterMouse(this.page, 'input[type="file"]');
      try {
        await fileInput.setInputFiles(filePath, { timeout: 90000 });
        return;
      } catch (err: any) {
        await this.captureUploadDebug(`set-input-files-failed-${attempt + 1}`);
        if (attempt === 2) {
          throw new Error(`elementHandle.setInputFiles failed after retries: ${err.message}`);
        }
        await this.page.goto(uploadUrl, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => undefined);
        await this.page.waitForTimeout(3000);
        await this.dismissUnsupportedBrowserInterstitial();
        await this.checkAccountVerification();
        await this.assertStudioAuthorized('upload page (retry)');
      }
    }
  }

  private async checkAccountVerification(): Promise<void> {
    if (!this.page) return;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const advanced = await this.tryAdvanceAccountChooser('account verification');
      if (!advanced) break;
      await this.dismissUnsupportedBrowserInterstitial();
      await this.page.waitForTimeout(2000);
    }
    const currentUrl = this.page.url();
    const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    const manualGoogleAuthChallenge =
      /accounts\.google\.com\/v3\/signin\/(?:identifier|challenge\/pwd|challenge\/selection|challenge\/dp|challenge\/ipp|challenge\/kpe)/i.test(currentUrl) ||
      /enter your password|show password|try another way|use your passkey|select "try another way"|email or phone|forgot email/i.test(bodyText);
    if (manualGoogleAuthChallenge) {
      await this.captureUploadDebug('google-auth-challenge');
      if (this.isHeadlessMode()) {
        throw new Error('Google sign-in challenge requires manual completion in headed mode.');
      }
      SysLogService.warn('[MatrixUploader] Google sign-in challenge detected. Please complete it in the headed browser.');
      await this.waitForManualAccountVerification();
      return;
    }
    if (/verify it'?s you|confirm it'?s really you|extra layer of security|to continue, we need to confirm/i.test(bodyText)) {
      await this.captureUploadDebug('account-verification-required');
      
      const nextBtn = this.page.locator('ytcp-confirmation-dialog ytcp-button, ytcp-button#confirm-button, ytcp-button').filter({ hasText: /^Next$/i }).first();
      if (await nextBtn.count()) {
        SysLogService.info('[MatrixUploader] Clicking "Next" on verification modal (precise selector)...');
        await nextBtn.click({ force: true }).catch(() => undefined);
        await this.page.waitForTimeout(5000);
      }

      if (this.isHeadlessMode()) {
        throw new Error('YouTube account verification required (Headless). Please run in headed mode.');
      }
      SysLogService.warn('[MatrixUploader] Account verification detected. Please complete it in the headed browser.');
      await this.waitForManualAccountVerification();
    }
  }

  private async clickFinalStudioAction(): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const deadline = Date.now() + this.resolveTimeout('E2E_YOUTUBE_FINAL_BUTTON_TIMEOUT_MS', 120000);
    while (Date.now() < deadline) {
      const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
      if (/verify it'?s you|confirm it'?s really you|extra layer of security|to continue, we need to confirm/i.test(bodyText)) {
        await this.captureUploadDebug('account-verification-required');
        if (this.isHeadlessMode()) {
          throw new Error('YouTube account verification required before final publish.');
        }
        await this.waitForManualAccountVerification();
        continue;
      }

      const clicked = await this.page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll(
          '#done-button, [test-id="done-button"], ytcp-button, tp-yt-paper-button, button'
        )) as HTMLElement[];
        const target = candidates.find((button) => {
          const text = (button.innerText || button.textContent || '').replace(/\s+/g, ' ').trim();
          const visible = button.offsetParent !== null;
          const disabled = button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';
          return visible && !disabled && (
            button.id === 'done-button' ||
            /^(publish|schedule|done)$/i.test(text) ||
            /publish|schedule|done/i.test(text)
          );
        });
        if (!target) return false;
        return true;
      });

      if (clicked) {
        await HumanJitter.jitterMouse(this.page, '#done-button, [test-id="done-button"], ytcp-button:has-text("Publish"), ytcp-button:has-text("Schedule")');
        await this.page.evaluate(() => {
          const candidates = Array.from(document.querySelectorAll(
            '#done-button, [test-id="done-button"], ytcp-button, tp-yt-paper-button, button'
          )) as HTMLElement[];
          const target = candidates.find((button) => {
            const text = (button.innerText || button.textContent || '').replace(/\s+/g, ' ').trim();
            const visible = button.offsetParent !== null;
            const disabled = button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';
            return visible && !disabled && (
              button.id === 'done-button' ||
              /^(publish|schedule|done)$/i.test(text) ||
              /publish|schedule|done/i.test(text)
            );
          });
          target?.click();
        });
        return;
      }
      await this.page.waitForTimeout(3000);
    }

    await this.captureUploadDebug('final-button-missing');
    throw new Error('Failed to find enabled YouTube Studio final publish button.');
  }

  private isHeadlessMode(): boolean {
    if (typeof process.env.YOUTUBE_UPLOAD_HEADLESS === 'string') {
      return process.env.YOUTUBE_UPLOAD_HEADLESS !== 'false';
    }
    return process.env.HEADLESS !== 'false';
  }

  private async waitForManualAccountVerification(): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const timeoutMs = this.resolveTimeout('E2E_YOUTUBE_MANUAL_VERIFY_TIMEOUT_MS', 900000);
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const currentUrl = this.page.url();
      const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
      const stillBlocked =
        /verify it'?s you|confirm it'?s really you|extra layer of security|to continue, we need to confirm/i.test(bodyText) ||
        /accounts\.google\.com\/v3\/signin\/(?:identifier|challenge\/pwd|challenge\/selection|challenge\/dp|challenge\/ipp|challenge\/kpe)/i.test(currentUrl) ||
        /enter your password|show password|try another way|use your passkey|select "try another way"|email or phone|forgot email/i.test(bodyText);
      if (!stillBlocked) {
        await this.page.waitForTimeout(3000);
        return;
      }
      await this.page.waitForTimeout(5000);
    }

    await this.captureUploadDebug('google-auth-timeout');
    throw new Error('YouTube/Google account verification was not completed before timeout.');
  }

  private async applyShortsMetadata(metadata: UploadMetadata): Promise<void> {
    await this.assertStudioAuthorized('applyShortsMetadata');
    await this.expandShowMore();
    await this.scrollUploadDialogForAdvancedMetadata();
    const result: MetadataApplicationResult = {
      tagsApplied: metadata.tags?.length ? await this.applyTags(metadata.tags) : null,
      missingPlaylists: metadata.playlists?.length ? await this.applyPlaylists(metadata.playlists) : [],
      alteredContent: (metadata.alteredContent || 'YES') === 'YES'
        ? await this.applyAlteredContentYes()
        : 'not_requested'
    };

    if (!metadata.strictMetadata) return;

    const errors: string[] = [];
    if (metadata.tags?.length && result.tagsApplied !== true) {
      errors.push(`tags field not applied: ${metadata.tags.join(', ')}`);
    }
    if (result.missingPlaylists.length > 0) {
      errors.push(`playlists not matched: ${result.missingPlaylists.join(', ')}`);
    }
    const allowMissingAltered = process.env.YOUTUBE_ALLOW_MISSING_ALTERED_CONTENT === 'true';
    if ((metadata.alteredContent || 'YES') === 'YES' && result.alteredContent !== 'clicked' && !allowMissingAltered) {
      errors.push(`altered content YES not confirmed: ${result.alteredContent}`);
    }

    if (errors.length > 0) {
      await this.captureUploadDebug('metadata-contract-failed');
      throw new Error(`YouTube Shorts metadata contract failed: ${errors.join('; ')}`);
    }
  }

  private async applyDetailsTextField(field: 'title' | 'description', value: string): Promise<void> {
    if (!this.page) return;
    const applied = await this.page.evaluate(({ fieldName, textValue }) => {
      const isVisible = (element: Element) => {
        const box = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
      };

      const normalize = (value: string | null | undefined) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const candidates = Array.from(document.querySelectorAll('#textbox, textarea, input, [contenteditable="true"]')) as HTMLElement[];
      const target = candidates.find((element) => {
        if (!isVisible(element)) return false;
        const aria = normalize(element.getAttribute('aria-label'));
        const placeholder = normalize(element.getAttribute('placeholder'));
        const container = normalize(element.closest('ytcp-social-suggestions-textbox, ytcp-form-input-container')?.textContent);
        if (fieldName === 'title') {
          return /title/.test(aria) || /title/.test(placeholder) || /^title\b/.test(container);
        }
        return /description/.test(aria) || /description/.test(placeholder) || /^description\b/.test(container);
      });
      if (!target) return false;

      target.focus();
      const currentValue = 'value' in target ? (target as HTMLInputElement).value : target.textContent;
      if (currentValue === textValue) return true;

      if ('value' in target) {
        (target as HTMLInputElement | HTMLTextAreaElement).value = textValue;
      } else {
        target.textContent = textValue;
      }
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: textValue }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, { fieldName: field, textValue: value }).catch(() => false);

    if (!applied) {
      const isAlreadySet = await this.page.evaluate(({ fieldName, textValue }) => {
        const body = document.body.innerText.toLowerCase();
        return body.includes(textValue.toLowerCase());
      }, { fieldName: field, textValue: value }).catch(() => false);

      if (!isAlreadySet) {
        SysLogService.warn(`[MatrixUploader] ${field} field not found and not set; Studio may keep current draft value.`);
      }
    }
  }

  private async expandShowMore(): Promise<void> {
    if (!this.page) return;
    const buttons = [
      this.page.getByRole('button', { name: /show more/i }).first(),
      this.page.getByText(/show more/i).first()
    ];
    for (const button of buttons) {
      if (await button.count().catch(() => 0)) {
        await button.click({ timeout: 5000 }).catch(() => undefined);
        await this.page.waitForTimeout(1000);
        return;
      }
    }
  }

  private async scrollUploadDialogForAdvancedMetadata(): Promise<void> {
    if (!this.page) return;
    const signalPattern = MatrixUploader.ADVANCED_METADATA_SIGNAL_PATTERN.source;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const hasSignals = await this.page.evaluate((patternSource) => {
        const text = (document.querySelector('ytcp-uploads-dialog') || document.body)?.textContent || '';
        return new RegExp(patternSource, 'i').test(text);
      }, signalPattern).catch(() => false);
      if (hasSignals) return;

      await this.page.evaluate(() => {
        const dialog = document.querySelector('ytcp-uploads-dialog') as HTMLElement | null;
        const root = (dialog || document.body) as HTMLElement;
        const candidates = Array.from(root.querySelectorAll('*')) as HTMLElement[];
        const scrollables = candidates.filter((el) => {
          try {
            return el.scrollHeight > el.clientHeight + 80;
          } catch {
            return false;
          }
        });
        const target = scrollables.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0];
        if (target) {
          target.scrollTop = Math.min(target.scrollHeight, (target.scrollTop || 0) + Math.max(600, Math.floor(target.clientHeight * 0.8)));
          return;
        }
        window.scrollBy(0, 900);
      }).catch(() => undefined);
      await this.page.waitForTimeout(600);
    }
  }

  private async applyTags(tags: string[]): Promise<boolean> {
    if (!this.page) return false;
    const requestedTags = tags.map(tag => tag.replace(/^#/, '').trim()).filter(Boolean);
    const value = requestedTags.join(', ');
    if (!value) return false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.scrollUploadDialogForAdvancedMetadata();
      if (await this.applyTagsViaKeyboard(requestedTags)) return true;
      const result = await this.page.evaluate(({ tagValue, tagList }) => {
        const isVisible = (element: Element) => {
          const box = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
        };
        const normalized = (text: string | null | undefined) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const clickTarget = (target: HTMLElement | null | undefined) => {
          if (!target) return;
          try {
            target.focus();
          } catch {}
          for (const type of ['mousedown', 'mouseup', 'click']) {
            target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
          }
          target.click?.();
        };
        const setValue = (target: HTMLElement, nextValue: string) => {
          const dispatchInputLike = (type: 'beforeinput' | 'input', data: string) => {
            try {
              target.dispatchEvent(new InputEvent(type, { bubbles: true, inputType: 'insertText', data }));
            } catch {
              target.dispatchEvent(new Event(type, { bubbles: true }));
            }
          };
          target.focus();
          clickTarget(target);
          if ('value' in target) {
            (target as HTMLInputElement | HTMLTextAreaElement).value = nextValue;
          } else {
            target.textContent = '';
            if (target instanceof HTMLElement) {
              target.innerText = '';
            }
            target.textContent = nextValue;
            if (target instanceof HTMLElement) {
              target.innerText = nextValue;
            }
          }
          dispatchInputLike('beforeinput', nextValue);
          dispatchInputLike('input', nextValue);
          target.dispatchEvent(new Event('change', { bubbles: true }));
          target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ',' }));
          target.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: ',' }));
          target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
          target.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
          target.blur?.();
        };
        const tagSelectors = [
          'input[aria-label*="tag" i]',
          'textarea[aria-label*="tag" i]',
          '#text-input[aria-label*="tag" i]',
          '[role="textbox"][aria-label*="tag" i]',
          'ytcp-chip-bar input',
          'ytcp-chip-bar textarea',
          'ytcp-chip-bar #text-input',
          'ytcp-chip-bar [role="textbox"]',
          'ytcp-chip-bar [contenteditable="true"]',
          'ytcp-social-suggestions-textbox input',
          'ytcp-social-suggestions-textbox textarea',
          'ytcp-social-suggestions-textbox #text-input',
          'ytcp-social-suggestions-textbox [role="textbox"]',
          'ytcp-social-suggestions-textbox [contenteditable="true"]',
          'ytcp-form-input-container #text-input',
          'ytcp-form-input-container [role="textbox"]',
          'ytcp-form-input-container [contenteditable="true"]',
          'ytcp-form-input-container input',
          'ytcp-form-input-container textarea'
        ];
        const tagHostSelectors = [
          'ytcp-social-suggestions-textbox',
          'ytcp-chip-bar',
          '[role="textbox"]',
          '[contenteditable="true"]',
          '#text-input',
          'input',
          'textarea'
        ];
        const locateTagContainer = () => {
          const containers = Array.from(document.querySelectorAll('ytcp-form-input-container, ytcp-video-metadata-editor-advanced, ytcp-video-metadata-editor, ytcp-social-suggestions-textbox, ytcp-chip-bar')) as HTMLElement[];
          return containers.find((container) => {
            const text = normalized(container.textContent);
            return /\btags?\b/.test(text) || /^tags\b/.test(text) || /enter a comma after each tag/.test(text);
          }) as HTMLElement | undefined;
        };
        const isTagEditor = (element: HTMLElement, withinTagContainer: boolean) => {
          const aria = normalized(element.getAttribute('aria-label'));
          const placeholder = normalized(element.getAttribute('placeholder'));
          const title = normalized(element.getAttribute('title'));
          const container = normalized(element.closest('ytcp-social-suggestions-textbox, ytcp-chip-bar, ytcp-form-input-container, ytcp-video-metadata-editor-advanced')?.textContent);
          const directEvidence = [aria, placeholder, title].join(' ');
          if (/title|required|description/.test(directEvidence)) return false;
          if (/\btags?\b/.test(directEvidence) || /comma after each tag/.test(container)) return true;
          return withinTagContainer && /\btags?\b/.test(container);
        };
        const findEditableTarget = (tagContainer: HTMLElement | null | undefined, requireVisible: boolean) => {
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          if (active && (!tagContainer || tagContainer.contains(active)) && isTagEditor(active, Boolean(tagContainer)) && (!requireVisible || isVisible(active))) {
            return active;
          }
          const pools = [
            ...(tagContainer ? tagSelectors.flatMap((selector) => Array.from(tagContainer.querySelectorAll(selector)) as HTMLElement[]) : []),
            ...Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"], #text-input, [role="textbox"]')) as HTMLElement[]
          ];
          const seen = new Set<HTMLElement>();
          for (const element of pools) {
            if (!element || seen.has(element)) continue;
            seen.add(element);
            if (requireVisible && !isVisible(element)) continue;
            if (isTagEditor(element, Boolean(tagContainer))) return element;
          }
          return null;
        };
        const revealEditor = (tagContainer: HTMLElement | null | undefined) => {
          if (!tagContainer) return;
          const hosts = [
            ...tagHostSelectors.flatMap((selector) => Array.from(tagContainer.querySelectorAll(selector)) as HTMLElement[]),
            tagContainer
          ];
          const seen = new Set<HTMLElement>();
          for (const host of hosts) {
            if (!host || seen.has(host)) continue;
            seen.add(host);
            if (!isVisible(host) && host !== tagContainer) continue;
            clickTarget(host);
          }
        };
        const verifyTagState = (tagContainer: HTMLElement | null | undefined, target: HTMLElement | null | undefined, tagsToVerify: string[]) => {
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          const fragments = [
            tagContainer?.textContent,
            target?.textContent,
            active?.textContent,
            target && 'value' in target ? String((target as HTMLInputElement | HTMLTextAreaElement).value || '') : '',
            active && 'value' in active ? String((active as HTMLInputElement | HTMLTextAreaElement).value || '') : ''
          ];
          const combined = normalized(fragments.filter(Boolean).join(' '));
          return tagsToVerify.every((tag) => combined.includes(normalized(tag)));
        };

        const tagContainer = locateTagContainer();
        let target = findEditableTarget(tagContainer, true) || findEditableTarget(tagContainer, false);
        if (!target && tagContainer) {
          revealEditor(tagContainer);
          target = findEditableTarget(tagContainer, true) || findEditableTarget(tagContainer, false);
        }
        if (!target) {
          return {
            matched: Boolean(tagContainer),
            applied: false,
            verified: false
          };
        }
        setValue(target, tagValue);
        return {
          matched: true,
          applied: true,
          verified: verifyTagState(tagContainer, target, tagList)
        };
      }, { tagValue: value, tagList: requestedTags }).catch(() => ({ matched: false, applied: false, verified: false }));

      if (result.verified) return true;
      
      await this.checkAccountVerification();
      await this.page.waitForTimeout(2000);
    }

    if (await this.waitForTagsApplied(requestedTags, 3, 1200)) {
      return true;
    }
    
    SysLogService.warn(`[MatrixUploader] Tags field not found; requested tags=${value}`);
    return false;
  }

  private async applyTagsViaKeyboard(requestedTags: string[]): Promise<boolean> {
    if (!this.page || typeof (this.page as any).locator !== 'function' || requestedTags.length === 0) return false;

    const tagContainer = this.page.locator('ytcp-form-input-container').filter({
      hasText: /tags can be useful|enter a comma after each tag|^tags$/i
    }).first();
    if (!await tagContainer.count().catch(() => 0)) return false;

    const editorCandidates = [
      tagContainer.locator('input#text-input[aria-label="Tags"]').first(),
      tagContainer.locator('input[aria-label*="tag" i]').first(),
      tagContainer.locator('#text-input').first(),
      tagContainer.locator('input').first()
    ];
    let editor = editorCandidates[0];
    let foundEditor = false;
    for (const candidate of editorCandidates) {
      if (await candidate.count().catch(() => 0)) {
        editor = candidate;
        foundEditor = true;
        break;
      }
    }
    if (!foundEditor) return false;

    await tagContainer.scrollIntoViewIfNeeded().catch(() => undefined);
    await tagContainer.click({ timeout: 5000, force: true }).catch(() => undefined);
    await editor.click({ timeout: 5000, force: true }).catch(() => undefined);

    for (const tag of requestedTags) {
      await editor.fill('').catch(() => undefined);
      await editor.type(tag, { delay: 35 }).catch(() => undefined);
      await this.page.keyboard.press(',').catch(() => undefined);
      await this.page.waitForTimeout(150);
    }
    await this.page.keyboard.press('Tab').catch(() => undefined);
    await this.page.waitForTimeout(400);

    return await this.waitForTagsApplied(requestedTags, 4, 800);
  }

  private async waitForTagsApplied(requestedTags: string[], maxAttempts: number, waitMs: number): Promise<boolean> {
    if (!this.page || requestedTags.length === 0) return false;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const verified = await this.page.evaluate((tagsToVerify) => {
        const normalized = (text: string | null | undefined) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const containers = Array.from(document.querySelectorAll('ytcp-form-input-container, ytcp-video-metadata-editor-advanced')) as HTMLElement[];
        const tagContainerEl = containers.find((container) => {
          const text = normalized(container.textContent);
          return /\btags?\b/.test(text) || /enter a comma after each tag/.test(text);
        });
        if (!tagContainerEl) return false;

        const chips = Array.from(tagContainerEl.querySelectorAll('ytcp-chip, ytcp-chip-bar tp-yt-paper-chip, tp-yt-paper-chip, [role="option"], [role="listitem"]'))
          .map((node) => normalized((node as HTMLElement).textContent))
          .filter(Boolean);
        const combined = normalized([
          tagContainerEl.textContent,
          ...chips
        ].join(' '));

        return tagsToVerify.every((tag) => combined.includes(normalized(tag)));
      }, requestedTags).catch(() => false);

      if (verified) return true;
      if (attempt < maxAttempts - 1) {
        await this.page.waitForTimeout(waitMs);
      }
    }

    return false;
  }

  private async applyPlaylists(playlists: string[]): Promise<string[]> {
    if (!this.page) return playlists;
    
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.scrollUploadDialogForAdvancedMetadata();
      const opened = await this.page.evaluate(() => {
        const normalized = (value: string | null | undefined) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const nodes = Array.from(document.querySelectorAll('ytcp-button, button, tp-yt-paper-button, div, span')) as HTMLElement[];
        const target = nodes.find((node) => {
          const text = normalized(node.innerText || node.textContent);
          return /\bplaylists?\b/.test(text) && node.offsetParent !== null;
        });
        target?.click();
        return Boolean(target);
      }).catch(() => false);
      if (opened) break;
      await this.checkAccountVerification();
      await this.page.waitForTimeout(2000);
    }

    const hasPlaylistDialog = await this.page.evaluate(() => {
      const text = (document.querySelector('ytcp-uploads-dialog') || document.body)?.textContent || '';
      return /playlists?\b|add to playlists?/i.test(text);
    }).catch(() => false);
    if (!hasPlaylistDialog) {
      SysLogService.warn(`[MatrixUploader] Playlist selector not found; requested playlists=${playlists.join(', ')}`);
      return playlists;
    }
    await this.page.waitForTimeout(1500);

    const missing: string[] = [];
    for (const playlist of playlists) {
      await this.scrollUploadDialogForAdvancedMetadata();
      const clicked = await this.page.evaluate((name) => {
        const normalized = String(name).trim().toLowerCase();
        const tokens = normalized.split(/[^a-z0-9]+/).filter(t => t.length > 1);
        if (tokens.length === 0 && normalized.length > 0) {
          tokens.push(normalized);
        }

        const nodes = Array.from(document.querySelectorAll('tp-yt-paper-checkbox, ytcp-checkbox-lit, label, div, span')) as HTMLElement[];
        let bestTarget: HTMLElement | null = null;
        let bestScore = 0;

        for (const node of nodes) {
          const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
          if (!text) continue;

          // Direct match is best
          if (text.includes(normalized)) {
            bestTarget = node;
            bestScore = 1.0;
            break;
          }

          // Fuzzy keyword overlap matching
          let matches = 0;
          for (const token of tokens) {
            if (text.includes(token)) {
              matches++;
            }
          }
          const score = tokens.length > 0 ? matches / tokens.length : 0;
          if (score > bestScore && score >= 0.5) { // minimum 50% keyword overlap
            bestScore = score;
            bestTarget = node;
          }
        }

        if (!bestTarget) return false;

        const checkbox = (bestTarget.closest('tp-yt-paper-checkbox, ytcp-checkbox-lit') || bestTarget.querySelector('tp-yt-paper-checkbox, ytcp-checkbox-lit')) as HTMLElement | null;
        if (!checkbox) return false;
        const checked = checkbox.getAttribute('aria-checked') === 'true' || checkbox.hasAttribute('checked');
        if (!checked) checkbox.click();
        return true;
      }, playlist).catch(() => false);
      if (!clicked) {
        missing.push(playlist);
        SysLogService.warn(`[MatrixUploader] Playlist not matched (fuzzy): ${playlist}`);
      }
    }

    const done = this.page.getByRole('button', { name: /done|save/i }).first();
    if (await done.count().catch(() => 0)) await done.click({ timeout: 10000 }).catch(() => undefined);
    await this.page.keyboard.press('Escape').catch(() => undefined);
    await this.page.waitForTimeout(1000);
    return missing;
  }

  private async applyAlteredContentYes(): Promise<'clicked' | 'missing_section'> {
    if (!this.page) return 'missing_section';
    const alteredContentPattern = MatrixUploader.ALTERED_CONTENT_SIGNAL_PATTERN.source;
    const directSelectors = [
      'tp-yt-paper-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"]',
      'ytcp-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"]',
      '[role="radio"][name="VIDEO_HAS_ALTERED_CONTENT_YES"]',
      '[aria-label="Yes, AI was used"]'
    ];
    
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.scrollUploadDialogForAdvancedMetadata();
      if (typeof (this.page as any).locator === 'function') {
        for (const selector of directSelectors) {
          const direct = this.page.locator(selector).first();
          if (await direct.count().catch(() => 0)) {
            await direct.scrollIntoViewIfNeeded().catch(() => undefined);
            await direct.click({ timeout: 5000, force: true }).catch(() => undefined);
            const checked = await direct.getAttribute('aria-checked').catch(() => null);
            if (checked === 'true') return 'clicked';
          }
        }
      }
      const result = await this.page.evaluate((patternSource) => {
        const sectionPattern = new RegExp(patternSource, 'i');
        const normalized = (value: string | null | undefined) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const clickTarget = (element: HTMLElement | null | undefined): boolean => {
          if (!element) return false;
          const clickable = (element.closest('tp-yt-paper-radio-button, ytcp-radio-button, [role="radio"], label, button') as HTMLElement | null) || element;
          clickable.click();
          return true;
        };
        const contextText = (element: HTMLElement | null | undefined): string => {
          const parts: string[] = [];
          let cursor: HTMLElement | null | undefined = element;
          for (let i = 0; cursor && i < 6; i += 1) {
            parts.push(cursor.innerText || cursor.textContent || '');
            cursor = cursor.parentElement;
          }
          return normalized(parts.join(' '));
        };
        const bodyText = document.body?.innerText || '';
        if (!sectionPattern.test(bodyText)) {
          return 'missing_section';
        }
        const named = Array.from(document.querySelectorAll('tp-yt-paper-radio-button, ytcp-radio-button')) as HTMLElement[];
        const direct = named.find((radio) => /\byes\b/i.test(radio.innerText || radio.textContent || '') && sectionPattern.test(contextText(radio)));
        if (direct && clickTarget(direct)) {
          return 'clicked';
        }
        const containers = Array.from(document.querySelectorAll('section, ytcp-form-input-container, div')) as HTMLElement[];
        const sectionCandidates = containers
          .map((item) => {
            const text = normalized(item.innerText || item.textContent || '');
            if (!sectionPattern.test(text)) return null;
            const score =
              (/\byes\b/.test(text) ? 1 : 0) +
              (/\bno\b/.test(text) ? 1 : 0) +
              Math.min(text.length / 500, 1);
            return { item, score };
          })
          .filter((entry): entry is { item: HTMLElement; score: number } => Boolean(entry))
          .sort((a, b) => b.score - a.score);
        for (const candidate of sectionCandidates) {
          const yes = Array.from(candidate.item.querySelectorAll('tp-yt-paper-radio-button, ytcp-radio-button, [role="radio"], label, button, div, span')).find((item) => {
            const text = normalized((item as HTMLElement).innerText || item.textContent || '');
            return /\byes\b/.test(text);
          }) as HTMLElement | undefined;
          if (yes && clickTarget(yes)) {
            return 'clicked';
          }
        }

        const allElements = Array.from(document.querySelectorAll('body *')) as HTMLElement[];
        const anchorIndex = allElements.findIndex((element) => sectionPattern.test(normalized(element.innerText || element.textContent || '')));
        if (anchorIndex >= 0) {
          const nearbyYes = allElements.slice(anchorIndex + 1).find((element) => {
            const text = normalized(element.innerText || element.textContent || '');
            if (!/\byes\b/.test(text)) return false;
            const tag = normalized(element.tagName);
            const role = normalized(element.getAttribute('role'));
            return tag === 'ytcp-radio-button' || tag === 'tp-yt-paper-radio-button' || role === 'radio' || tag === 'label' || tag === 'button' || tag === 'div' || tag === 'span';
          });
          if (nearbyYes && clickTarget(nearbyYes)) {
          return 'clicked';
        }
        }
        return 'unmatched';
      }, alteredContentPattern).catch(() => 'error');

      if (result === 'clicked') return 'clicked';
      if (result === 'missing_section') {
        await this.checkAccountVerification();
        await this.page.waitForTimeout(2000);
        continue;
      }

      if (result === 'unmatched' || result === 'error') {
        await this.captureUploadDebug('altered-content-not-set');
        throw new Error('Failed to set YouTube Altered Content = Yes.');
      }
    }
    
    SysLogService.warn('[MatrixUploader] Altered Content section not found; continuing after metadata scan.');
    return 'missing_section';
  }

  private shouldSchedule(scheduledDate?: string, scheduledTime?: string, scheduledAtUtc?: string | null): boolean {
    return this.resolveScheduleInput(scheduledDate, scheduledTime, scheduledAtUtc) !== null;
  }

  private resolveScheduleInput(scheduledDate?: string, scheduledTime?: string, scheduledAtUtc?: string | null): { scheduledDate: string; scheduledTime: string } | null {
    if (scheduledDate && scheduledTime) {
      const normalizedTime = /^\d{1,2}:\d{2}$/.test(scheduledTime) ? `${scheduledTime}:00` : scheduledTime;
      const scheduledAt = Date.parse(`${scheduledDate}T${normalizedTime}`);
      if (Number.isFinite(scheduledAt) && scheduledAt > Date.now() + 5 * 60_000) {
        return {
          scheduledDate,
          scheduledTime: scheduledTime.slice(0, 5)
        };
      }
    }

    if (!scheduledAtUtc) return null;
    const scheduledAtFromUtc = Date.parse(scheduledAtUtc);
    if (!Number.isFinite(scheduledAtFromUtc) || scheduledAtFromUtc <= Date.now() + 5 * 60_000) return null;
    const parts = this.zonedParts(new Date(scheduledAtFromUtc), process.env.YOUTUBE_AUDIENCE_TIMEZONE || 'America/New_York');
    return {
      scheduledDate: `${parts.year}-${this.pad(parts.month)}-${this.pad(parts.day)}`,
      scheduledTime: `${this.pad(parts.hour)}:${this.pad(parts.minute)}`
    };
  }

  private zonedParts(date: Date, timezone: string): { year: number; month: number; day: number; hour: number; minute: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: Number(map.hour) % 24,
      minute: Number(map.minute)
    };
  }

  private pad(value: number): string {
    return String(value).padStart(2, '0');
  }

  private async waitForStudioChecksReady(): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const timeoutMs = this.resolveTimeout('E2E_YOUTUBE_CHECKS_TIMEOUT_MS', 900000);
    const startedAt = Date.now();
    let lastStatus = 'CHECKS_PENDING';

    while (Date.now() - startedAt < timeoutMs) {
      const status = await this.page.evaluate(() => {
        const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;
        const text = (dialog.textContent || '').replace(/\s+/g, ' ').trim();
        const lower = text.toLowerCase();
        const explicitReady =
          /checks complete|no issues found|no issues detected|copyright check complete|visibility/i.test(text);
        const stillRunning =
          /checks are still running|checking|running checks|copyright checks|processing checks/i.test(text);
        const manualReview =
          /publish anyway|review before publish|requires review|policy issue|copyright claim/i.test(text);

        return {
          ready: !stillRunning && explicitReady && !manualReview,
          stillRunning,
          manualReview,
          sample: lower.slice(0, 220) || 'CHECKS_PENDING'
        };
      });

      lastStatus = status.sample;
      if (status.ready) return;
      if (status.manualReview && !status.stillRunning) {
        return;
      }

      await this.page.waitForTimeout(5000);
    }

    throw new Error(`YouTube Studio checks did not settle before publish. Last observed: ${lastStatus}`);
  }

  private async waitForUploadComplete(onProgress?: UploadProgressCallback): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const uploadStartTime = Date.now();
    const uploadTimeoutMs = this.resolveTimeout('E2E_YOUTUBE_UPLOAD_TIMEOUT_MS', 1800000);
    let lastProgress = 0;
    let lastStatus = 'UPLOAD_PENDING';

    while (Date.now() - uploadStartTime < uploadTimeoutMs) {
      const uploadState = await this.page.evaluate(() => {
        const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;
        const text = (dialog.textContent || '').replace(/\s+/g, ' ').trim();
        const spans = Array.from(dialog.querySelectorAll('span')).map(span => span.textContent?.trim() || '');
        const combined = [text, ...spans].join(' ');
        const percentMatch = combined.match(/(\d+)%\s*(uploaded|已上传|uploading)?/i);
        const complete =
          /upload complete|processing will begin shortly|checks complete|上传完成|处理中|正在处理/i.test(combined) ||
          /100%\s*(uploaded|已上传)/i.test(combined);

        return {
          complete,
          progress: percentMatch ? Number(percentMatch[1]) : null,
          statusText: complete ? 'UPLOAD_COMPLETE_CONFIRMED' : (percentMatch?.[0] || combined.slice(0, 120) || 'UPLOAD_PENDING')
        };
      });

      if (typeof uploadState.progress === 'number') {
        lastProgress = Math.max(lastProgress, Math.min(99, uploadState.progress));
        lastStatus = uploadState.statusText;
        onProgress?.(lastProgress, lastStatus);
      }

      if (uploadState.complete) {
        onProgress?.(100, 'UPLOAD_COMPLETE_CONFIRMED');
        return;
      }

      await this.page.waitForTimeout(3000);
    }

    throw new Error(`YouTube Studio upload did not reach a confirmed complete state. Last observed: ${lastProgress}% ${lastStatus}`);
  }

  private async dismissUnsupportedBrowserInterstitial(): Promise<void> {
    if (!this.page) return;
    const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    if (!/unsupported browser|old browser version|SKIP TO YOUTUBE STUDIO/i.test(bodyText)) return;

    const skip = this.page.getByText(/skip to youtube studio/i).first();
    if (await skip.count()) {
      await skip.click({ timeout: 15000 });
      await this.page.waitForLoadState('domcontentloaded', { timeout: 60000 }).catch(() => undefined);
      await this.page.waitForTimeout(5000);
      return;
    }

    await this.page.evaluate(() => {
      const candidates = Array.from(document.querySelectorAll('a, button, div, span')) as HTMLElement[];
      const target = candidates.find((element) => /skip to youtube studio/i.test(element.innerText || element.textContent || ''));
      target?.click();
    });
    await this.page.waitForTimeout(5000);
  }

  private resolveTimeout(envName: string, fallbackMs: number): number {
    const value = Number(process.env[envName]);
    return Number.isFinite(value) && value > 0 ? value : fallbackMs;
  }

  private getKnownGoogleAccountHints(): string[] {
    if (this.profileId === 'KAREN_AI') {
      return ['Mark Bobl', 'bat08738@gmail.com'];
    }
    return [];
  }

  private normalizeDebugReason(reason: string): string {
    const normalized = reason.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return normalized || 'unknown';
  }

  private async tryAdvanceAccountChooser(stage: string): Promise<boolean> {
    if (!this.page) return false;

    const currentUrl = this.page.url();
    const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    const isAccountChooser =
      /accounts\.google\.com/i.test(currentUrl) &&
      /choose an account|选择账号|use another account|使用其他账号|remove an account|移除账号|signed out|currently signed out/i.test(bodyText);
    if (!isAccountChooser) return false;

    const knownAccountHints = this.getKnownGoogleAccountHints();
    await this.captureUploadDebug(`account-chooser-${this.normalizeDebugReason(stage)}`);

    const clickCandidates = [
      ...knownAccountHints.map((hint) => this.page!.getByText(new RegExp(hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')).first()),
      ...knownAccountHints.map((hint) => this.page!.locator(`[data-identifier="${hint}"]`).first()),
      this.page.getByText(/Use another account/i).first(),
      this.page.locator('[role="button"], [role="link"]').filter({
        hasText: new RegExp([...knownAccountHints, 'Use another account'].join('|'), 'i')
      }).first()
    ];

    for (const candidate of clickCandidates) {
      if (await candidate.count().catch(() => 0)) {
        const clicked = await candidate.click({ timeout: 5000, force: true }).then(() => true).catch(() => false);
        if (clicked) {
          await this.page.waitForTimeout(2500);
          return true;
        }
      }
    }

    for (let i = 0; i < 4; i += 1) {
      await this.page.keyboard.press('Tab').catch(() => undefined);
      await this.page.waitForTimeout(200);
    }
    const submitted = await this.page.keyboard.press('Enter').then(() => true).catch(() => false);
    if (submitted) {
      await this.page.waitForTimeout(2500);
      return true;
    }

    return false;
  }

  private async assertStudioAuthorized(stage: string): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');
    const debugStage = this.normalizeDebugReason(stage);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const currentUrl = this.page.url();
      const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
      const unauthorized =
        /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl) ||
        /email or phone|password|use your google account|sign in|signed out|currently signed out|choose an account|use another account|remove an account/i.test(bodyText);

      if (!unauthorized) return;

      const advanced = await this.tryAdvanceAccountChooser(stage);
      if (!advanced) {
        await this.captureUploadDebug(`auth-required-${debugStage}`);
        throw new Error(`[MatrixUploader] YouTube Studio authorization required during ${stage}: ${currentUrl}`);
      }

      await this.dismissUnsupportedBrowserInterstitial();
      await this.page.waitForTimeout(2500);
    }

    const currentUrl = this.page.url();
    await this.captureUploadDebug(`auth-required-${debugStage}`);
    throw new Error(`[MatrixUploader] YouTube Studio authorization required during ${stage}: ${currentUrl}`);
  }

  private async extractVideoUrl(): Promise<string> {
    if (!this.page) return '';
    try {
      const urlElement = await this.page.waitForSelector('a.ytcp-video-info', { state: 'visible', timeout: 5000 });
      const href = (await urlElement.getAttribute('href')) || '';
      if (this.parseVideoId(href)) return href;
    } catch {}

    return await this.page.evaluate(() => {
      const fromLocation = window.location.href.match(/\/video\/([a-zA-Z0-9_-]{6,})\//)?.[1];
      if (fromLocation) return `https://youtu.be/${fromLocation}`;

      const anchors = Array.from(document.querySelectorAll('a')) as HTMLAnchorElement[];
      const anchor = anchors.find((item) => /(?:youtube\.com\/watch\?v=|youtube\.com\/shorts\/|youtu\.be\/)/i.test(item.href || ''));
      if (anchor?.href) return anchor.href;

      const text = document.body?.innerText || '';
      const textUrl = text.match(/https?:\/\/(?:www\.)?youtube\.com\/watch\?v=[a-zA-Z0-9_-]{6,}/)?.[0]
        || text.match(/https?:\/\/(?:www\.)?youtube\.com\/shorts\/[a-zA-Z0-9_-]{6,}/)?.[0]
        || text.match(/https?:\/\/youtu\.be\/[a-zA-Z0-9_-]{6,}/)?.[0];
      return textUrl || '';
    }).catch(() => '');
  }

  private async waitForVideoUrlAfterPublish(): Promise<string> {
    if (!this.page) return '';
    const deadline = Date.now() + this.resolveTimeout('E2E_YOUTUBE_FINAL_URL_TIMEOUT_MS', 60000);
    while (Date.now() < deadline) {
      const url = await this.extractVideoUrl();
      if (this.parseVideoId(url)) return url;
      await this.page.waitForTimeout(3000);
    }
    return '';
  }

  private async captureUploadDebug(reason: string): Promise<void> {
    if (!this.page) return;
    const dir = path.join(process.cwd(), '.runtime', 'youtube-upload-debug');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const prefix = path.join(dir, `${stamp}-${this.profileId}-${reason}`);
    await this.page.screenshot({ path: `${prefix}.png`, fullPage: true }).catch(() => undefined);
    const snapshot = await this.page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a')).map((anchor) => ({
        text: (anchor.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        href: (anchor as HTMLAnchorElement).href || ''
      })).filter((item) => item.text || item.href).slice(0, 80);
      const aiPattern = /altered content|synthetic content|how your content was made|ai-generated|ai generated|\bai use\b|was ai used/i;
      const tagPattern = /\btags?\b|comma after each tag/i;
      const radioCandidates = Array.from(document.querySelectorAll('tp-yt-paper-radio-button, ytcp-radio-button, [role="radio"], label, button, div, span'))
        .map((element, index) => {
          const el = element as HTMLElement;
          const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          const context = (el.parentElement?.innerText || el.parentElement?.textContent || '').replace(/\s+/g, ' ').trim();
          if (!text) return null;
          if (!/\byes\b|\bno\b/i.test(text) && !aiPattern.test(context)) return null;
          return {
            index,
            tag: el.tagName,
            text: text.slice(0, 200),
            role: el.getAttribute('role') || '',
            name: el.getAttribute('name') || '',
            ariaChecked: el.getAttribute('aria-checked') || '',
            ariaLabel: el.getAttribute('aria-label') || '',
            context: context.slice(0, 300)
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 80);
      const aiSections = Array.from(document.querySelectorAll('section, ytcp-form-input-container, div'))
        .map((element, index) => {
          const el = element as HTMLElement;
          const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!aiPattern.test(text)) return null;
          return {
            index,
            tag: el.tagName,
            text: text.slice(0, 500)
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 40);
      const tagCandidates = Array.from(document.querySelectorAll('input, textarea, [role="textbox"], [contenteditable="true"], ytcp-social-suggestions-textbox, ytcp-chip-bar, ytcp-form-input-container'))
        .map((element, index) => {
          const el = element as HTMLElement;
          const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          const container = (el.closest('ytcp-form-input-container, ytcp-video-metadata-editor-advanced, ytcp-social-suggestions-textbox, ytcp-chip-bar')?.textContent || '').replace(/\s+/g, ' ').trim();
          const value = 'value' in el ? String((el as HTMLInputElement | HTMLTextAreaElement).value || '') : '';
          const evidence = [text, container, value, el.getAttribute('aria-label') || '', el.getAttribute('placeholder') || ''].join(' ');
          if (!tagPattern.test(evidence)) return null;
          return {
            index,
            tag: el.tagName,
            id: el.id || '',
            role: el.getAttribute('role') || '',
            ariaLabel: el.getAttribute('aria-label') || '',
            placeholder: el.getAttribute('placeholder') || '',
            contenteditable: el.getAttribute('contenteditable') || '',
            value: value.slice(0, 200),
            text: text.slice(0, 200),
            container: container.slice(0, 300)
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 80);
      const tagSections = Array.from(document.querySelectorAll('section, ytcp-form-input-container, ytcp-video-metadata-editor-advanced, ytcp-social-suggestions-textbox, ytcp-chip-bar, div'))
        .map((element, index) => {
          const el = element as HTMLElement;
          const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!tagPattern.test(text)) return null;
          return {
            index,
            tag: el.tagName,
            text: text.slice(0, 500)
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 40);
      return {
        url: window.location.href,
        title: document.title,
        body: (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 5000),
        links,
        radioCandidates,
        aiSections,
        tagCandidates,
        tagSections
      };
    }).catch((error: any) => ({ error: error?.message || String(error) }));
    fs.writeFileSync(`${prefix}.json`, JSON.stringify(snapshot, null, 2));
  }

  private parseVideoId(videoUrl: string): string {
    const match =
      videoUrl.match(/[?&]v=([a-zA-Z0-9_-]{6,})/) ||
      videoUrl.match(/\/shorts\/([a-zA-Z0-9_-]{6,})/) ||
      videoUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{6,})/) ||
      videoUrl.match(/\/video\/([a-zA-Z0-9_-]{6,})\//);
    return match ? match[1] : '';
  }

  public async cleanup(): Promise<void> {
    if (this.context) {
      try {
        await this.context.close();
      } finally {
        this.context = null;
        this.page = null;
      }
    }
  }
}
