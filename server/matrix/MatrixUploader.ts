import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from '../services/sysLogService';
import { AutoRepair } from './AutoRepair';
import { CircuitBreaker } from '../services/circuitBreaker';
import { SovereigntyGate } from '../services/SovereigntyGate';
import { StealthProfile } from './StealthProfile';
import { ProxyPool } from './ProxyPool';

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

  private async init(): Promise<void> {
    if (this.context && this.page) return;
    if (!fs.existsSync(this.userDataDir)) fs.mkdirSync(this.userDataDir, { recursive: true });

    const fingerprint = StealthProfile.generate(this.profileId);
    const proxy = MatrixUploader.proxyPool.getPlaywrightProxy(this.profileId);

    const launchOptions: any = {
      headless: process.env.HEADLESS !== 'false',
      viewport: fingerprint.viewport,
      userAgent: fingerprint.userAgent,
      locale: fingerprint.locale,
      timezoneId: fingerprint.timezone,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--mute-audio'],
    };
    if (proxy) launchOptions.proxy = proxy;

    this.context = await chromium.launchPersistentContext(this.userDataDir, launchOptions);
    await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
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

    await this.page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await this.page.waitForTimeout(3000);
    await this.dismissUnsupportedBrowserInterstitial();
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
    await this.assertStudioAuthorized('upload page');

    const fileInput = await this.page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 120000 });
    await fileInput.setInputFiles(filePath);

    await this.waitForUploadComplete(onProgress);

    await this.applyDetailsTextField('title', title);
    await this.applyDetailsTextField('description', description);

    await this.applyShortsMetadata(metadata);

    await this.page.evaluate(() => {
      const radio = document.querySelector('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]') as HTMLElement | null;
      if (radio) radio.click();
    });

    for (let i = 0; i < 3; i += 1) {
      await this.page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('#next-button')).find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled')) as HTMLElement | undefined;
        if (btn) btn.click();
      });
      await this.page.waitForTimeout(1200);
    }

    const scheduleInput = this.resolveScheduleInput(scheduledDate, scheduledTime, metadata.scheduledAtUtc);
    if (scheduleInput) {
      await this.page.evaluate(([date, time]) => {
        const scheduleRadio = document.querySelector('tp-yt-paper-radio-button[name="SCHEDULE"]') as HTMLElement | null;
        if (scheduleRadio) scheduleRadio.click();
        setTimeout(() => {
          const dateInput = document.querySelector('#datepicker-trigger input') as HTMLInputElement | null;
          const timeInput = document.querySelector('#time-of-day-trigger input') as HTMLInputElement | null;
          if (dateInput) {
            dateInput.value = String(date);
            dateInput.dispatchEvent(new Event('input', { bubbles: true }));
            dateInput.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (timeInput) {
            timeInput.value = String(time);
            timeInput.dispatchEvent(new Event('input', { bubbles: true }));
            timeInput.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }, 1000);
      }, [scheduleInput.scheduledDate, scheduleInput.scheduledTime]);
      await this.page.waitForTimeout(3000);
    } else {
      await this.page.evaluate(() => {
        const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement | null;
        if (radio) radio.click();
      });
      await this.page.waitForTimeout(1000);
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
        target.click();
        return true;
      });

      if (clicked) return;
      await this.page.waitForTimeout(3000);
    }

    await this.captureUploadDebug('final-button-missing');
    throw new Error('Failed to find enabled YouTube Studio final publish button.');
  }

  private isHeadlessMode(): boolean {
    return process.env.HEADLESS !== 'false';
  }

  private async waitForManualAccountVerification(): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const timeoutMs = this.resolveTimeout('E2E_YOUTUBE_MANUAL_VERIFY_TIMEOUT_MS', 900000);
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
      if (!/verify it'?s you|confirm it'?s really you|extra layer of security|to continue, we need to confirm/i.test(bodyText)) {
        await this.page.waitForTimeout(3000);
        return;
      }
      await this.page.waitForTimeout(5000);
    }

    await this.captureUploadDebug('account-verification-timeout');
    throw new Error('YouTube account verification was not completed before timeout.');
  }

  private async applyShortsMetadata(metadata: UploadMetadata): Promise<void> {
    await this.expandShowMore();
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
      SysLogService.warn(`[MatrixUploader] ${field} field not found; Studio may keep current draft value.`);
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

  private async applyTags(tags: string[]): Promise<boolean> {
    if (!this.page) return false;
    const value = tags.map(tag => tag.replace(/^#/, '').trim()).filter(Boolean).join(', ');
    if (!value) return false;
    const applied = await this.page.evaluate((tagValue) => {
      const candidates = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"], #text-input')) as HTMLElement[];
      const isVisible = (element: Element) => {
        const box = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
      };
      const normalized = (text: string | null | undefined) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const target = candidates.find((element) => {
        if (!isVisible(element)) return false;
        const aria = normalized(element.getAttribute('aria-label'));
        const placeholder = normalized(element.getAttribute('placeholder'));
        const title = normalized(element.getAttribute('title'));
        const container = normalized(element.closest('ytcp-form-input-container, ytcp-video-metadata-editor-advanced')?.textContent);
        const directEvidence = [aria, placeholder, title].join(' ');
        if (/title|required|description/.test(directEvidence)) return false;
        if (/tags?|comma after each tag/.test(directEvidence)) return true;
        return /^tags\b/.test(container) || /enter a comma after each tag/.test(container);
      }) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | undefined;
      if (!target) return false;
      if ('value' in target) {
        target.value = tagValue;
      } else {
        target.textContent = tagValue;
      }
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: tagValue }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, value).catch(() => false);
    if (!applied) SysLogService.warn(`[MatrixUploader] Tags field not found; requested tags=${value}`);
    return applied;
  }

  private async applyPlaylists(playlists: string[]): Promise<string[]> {
    if (!this.page) return playlists;
    const openButton = this.page.getByRole('button', { name: /playlist|select/i }).first();
    if (!(await openButton.count().catch(() => 0))) {
      SysLogService.warn(`[MatrixUploader] Playlist selector not found; requested playlists=${playlists.join(', ')}`);
      return playlists;
    }
    await openButton.click({ timeout: 10000 }).catch(() => undefined);
    await this.page.waitForTimeout(1500);

    const missing: string[] = [];
    for (const playlist of playlists) {
      const clicked = await this.page.evaluate((name) => {
        const normalized = String(name).trim().toLowerCase();
        const nodes = Array.from(document.querySelectorAll('tp-yt-paper-checkbox, ytcp-checkbox-lit, label, div')) as HTMLElement[];
        const target = nodes.find((node) => (node.innerText || node.textContent || '').trim().toLowerCase() === normalized);
        const checkbox = (target?.closest('tp-yt-paper-checkbox, ytcp-checkbox-lit') || target?.querySelector('tp-yt-paper-checkbox, ytcp-checkbox-lit')) as HTMLElement | null;
        if (!checkbox) return false;
        const checked = checkbox.getAttribute('aria-checked') === 'true' || checkbox.hasAttribute('checked');
        if (!checked) checkbox.click();
        return true;
      }, playlist).catch(() => false);
      if (!clicked) {
        missing.push(playlist);
        SysLogService.warn(`[MatrixUploader] Playlist not matched: ${playlist}`);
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
    const result = await this.page.evaluate(() => {
      const bodyText = document.body?.innerText || '';
      if (!/altered content|synthetic content|how your content was made/i.test(bodyText)) {
        return 'missing_section';
      }
      const named = Array.from(document.querySelectorAll('tp-yt-paper-radio-button, ytcp-radio-button')) as HTMLElement[];
      const direct = named.find((radio) => /yes/i.test(radio.innerText || radio.textContent || '') && /altered|synthetic|content was made/i.test(radio.parentElement?.textContent || ''));
      if (direct) {
        direct.click();
        return 'clicked';
      }
      const containers = Array.from(document.querySelectorAll('section, ytcp-form-input-container, div')) as HTMLElement[];
      const section = containers.find((item) => /altered content|synthetic content|how your content was made/i.test(item.innerText || item.textContent || ''));
      const yes = section
        ? Array.from(section.querySelectorAll('tp-yt-paper-radio-button, ytcp-radio-button, label, div, span')).find((item) => /(^|\s)yes(\s|$)/i.test((item as HTMLElement).innerText || item.textContent || '')) as HTMLElement | undefined
        : undefined;
      if (yes) {
        yes.click();
        return 'clicked';
      }
      return 'unmatched';
    }).catch(() => 'error');

    if (result === 'unmatched' || result === 'error') {
      await this.captureUploadDebug('altered-content-not-set');
      throw new Error('Failed to set YouTube Altered Content = Yes.');
    }
    if (result === 'missing_section') {
      SysLogService.warn('[MatrixUploader] Altered Content section not found; continuing after metadata scan.');
      return 'missing_section';
    }
    return 'clicked';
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
          ready: explicitReady && !stillRunning && !manualReview,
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

  private async assertStudioAuthorized(stage: string): Promise<void> {
    if (!this.page) throw new Error('Page not initialized');

    const currentUrl = this.page.url();
    const bodyText = await this.page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    const unauthorized =
      /accounts\.google\.com|signin|ServiceLogin/i.test(currentUrl) ||
      /email or phone|password|use your google account|sign in/i.test(bodyText);

    if (unauthorized) {
      throw new Error(`[MatrixUploader] YouTube Studio authorization required during ${stage}: ${currentUrl}`);
    }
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
      const anchor = anchors.find((item) => /(?:youtube\.com\/watch\?v=|youtu\.be\/)/i.test(item.href || ''));
      if (anchor?.href) return anchor.href;

      const text = document.body?.innerText || '';
      const textUrl = text.match(/https?:\/\/(?:www\.)?youtube\.com\/watch\?v=[a-zA-Z0-9_-]{6,}/)?.[0]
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
      return {
        url: window.location.href,
        title: document.title,
        body: (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 5000),
        links
      };
    }).catch((error: any) => ({ error: error?.message || String(error) }));
    fs.writeFileSync(`${prefix}.json`, JSON.stringify(snapshot, null, 2));
  }

  private parseVideoId(videoUrl: string): string {
    const match =
      videoUrl.match(/[?&]v=([a-zA-Z0-9_-]{6,})/) ||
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
