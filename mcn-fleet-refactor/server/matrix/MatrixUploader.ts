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
      headless: true,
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
  ): Promise<UploadResult> {
    return this.circuitBreaker.execute(async () => {
      if (!this.context || !this.page) await this.init();
      const result = await this.uploadVideo(filePath, title, description, scheduledDate, scheduledTime);
      SysLogService.info(`[MatrixUploader] Upload completed for ${channelLogicId}: ${result.youtubeUrl}`);
      return result;
    }, async () => {
      throw new Error('Circuit Breaker is OPEN for MatrixUploader');
    });
  }

  private async uploadVideo(
    filePath: string,
    title: string,
    description: string,
    scheduledDate?: string,
    scheduledTime?: string,
  ): Promise<UploadResult> {
    if (!this.page) throw new Error('Page not initialized');
    if (!fs.existsSync(filePath)) throw new Error(`Asset file not found: ${filePath}`);

    await this.page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await this.page.waitForTimeout(3000);

    const channelId = await this.page.evaluate(() => {
      const match = window.location.href.match(/channel\/(UC[a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    });

    if (channelId) {
      await this.page.goto(`https://studio.youtube.com/channel/${channelId}/videos/upload?d=ud`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await this.page.waitForTimeout(3000);
    }

    const fileInput = await this.page.waitForSelector('input[type="file"]', { state: 'attached' });
    await fileInput.setInputFiles(filePath);

    const uploadStartTime = Date.now();
    while (Date.now() - uploadStartTime < 600000) {
      const progressText = await this.page.evaluate(() => {
        const dialog = document.querySelector('ytcp-uploads-dialog') || document.body;
        const spans = dialog.querySelectorAll('span');
        for (const span of spans) {
          const text = span.textContent?.trim() || '';
          if (text.match(/\d+%\s*(uploaded|已上传)/i) || text.match(/uploading\s+\d+%/i)) return text;
          if (text.match(/upload complete.*processing/i) || text.match(/上传完成.*处理/i)) return 'UPLOAD_COMPLETE';
        }
        return null;
      });
      if (progressText === 'UPLOAD_COMPLETE') break;
      const match = progressText?.match(/(\d+)%/);
      if (match && parseInt(match[1], 10) >= 100) break;
      await this.page.waitForTimeout(3000);
    }

    try {
      await this.page.fill('#textbox[aria-label*="Title" i]', '');
      await this.page.type('#textbox[aria-label*="Title" i]', title);
    } catch {}
    try {
      await this.page.fill('#textbox[aria-label*="Description" i]', '');
      await this.page.type('#textbox[aria-label*="Description" i]', description);
    } catch {}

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

    if (scheduledDate && scheduledTime) {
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
      }, [scheduledDate, scheduledTime]);
      await this.page.waitForTimeout(3000);
    } else {
      await this.page.evaluate(() => {
        const radio = document.querySelector('tp-yt-paper-radio-button[name="PUBLIC"]') as HTMLElement | null;
        if (radio) radio.click();
      });
      await this.page.waitForTimeout(1000);
    }

    const prePublishUrl = await this.extractVideoUrl();
    await SovereigntyGate.validateIPEPulse(this.page);

    await this.page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('#done-button, [test-id="done-button"]')).find(b => (b as HTMLElement).offsetParent !== null && !b.hasAttribute('disabled')) as HTMLElement | undefined;
      if (btn) btn.click();
    });
    await this.page.waitForTimeout(3000);

    const publishAnywayBtn = await this.page.$(':text("Publish anyway")');
    if (publishAnywayBtn) {
      throw new Error('Studio content-check dialog requires manual review before publish.');
    }

    await this.page.waitForTimeout(5000);
    const youtubeUrl = (await this.extractVideoUrl()) || prePublishUrl;
    const youtubeVideoId = this.parseVideoId(youtubeUrl);
    if (!youtubeUrl || !youtubeVideoId) {
      throw new Error('Failed to extract final youtubeUrl/youtubeVideoId after Studio publish.');
    }

    return { youtubeUrl, youtubeVideoId };
  }

  private async extractVideoUrl(): Promise<string> {
    if (!this.page) return '';
    try {
      const urlElement = await this.page.waitForSelector('a.ytcp-video-info', { state: 'visible', timeout: 5000 });
      return (await urlElement.getAttribute('href')) || '';
    } catch {
      return '';
    }
  }

  private parseVideoId(videoUrl: string): string {
    const match = videoUrl.match(/[?&]v=([a-zA-Z0-9_-]{6,})/) || videoUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{6,})/);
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
