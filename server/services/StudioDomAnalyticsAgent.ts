import { WebGhostEngine } from './WebGhostEngine';
import { SysLogService } from './sysLogService';

interface StudioDomRequest {
  id: string;
  title?: string | null;
  youtubeUrl?: string | null;
  youtubeVideoId?: string | null;
}

interface StudioDomPayload {
  values: Record<string, number | string | boolean>;
  pages: Array<{ url: string; title: string; textSample: string }>;
}

export class StudioDomAnalyticsAgent extends WebGhostEngine {
  constructor() {
    super(
      'StudioDomAnalytics',
      process.env.STUDIO_DOM_RUNTIME_PROFILE || 'askstudio-dom-runtime',
      process.env.STUDIO_DOM_SOURCE_PROFILE || process.env.ASKSTUDIO_SOURCE_PROFILE || 'askstudio'
    );
  }

  protected async interact(prompt: string): Promise<string> {
    if (!this.page) throw new Error('Page not initialized');
    const request = this.parseRequest(prompt);
    const urls = this.buildUrls(request);
    const pages: StudioDomPayload['pages'] = [];
    const mergedValues: Record<string, number | string | boolean> = {};

    for (const url of urls) {
      try {
        await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await this.page.locator('body').waitFor({ state: 'attached', timeout: 15_000 }).catch(() => undefined);
        let pagePayload = await this.readPageText();
        for (let poll = 0; poll < 4 && !StudioDomAnalyticsAgent.isUsableStudioText(pagePayload.text); poll++) {
          await this.page.waitForTimeout(3000);
          pagePayload = await this.readPageText();
        }
        if (!StudioDomAnalyticsAgent.isUsableStudioText(pagePayload.text) && /Video analytics\s+Advanced mode/i.test(pagePayload.text)) {
          await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => undefined);
          await this.page.waitForTimeout(5000);
          pagePayload = await this.readPageText();
          for (let poll = 0; poll < 4 && !StudioDomAnalyticsAgent.isUsableStudioText(pagePayload.text); poll++) {
            await this.page.waitForTimeout(3000);
            pagePayload = await this.readPageText();
          }
        }

        pages.push({
          url: pagePayload.url,
          title: pagePayload.title,
          textSample: pagePayload.text.replace(/\s+/g, ' ').slice(0, 1000)
        });

        if (StudioDomAnalyticsAgent.isUsableStudioText(pagePayload.text)) {
          const pageValues = StudioDomAnalyticsAgent.extractValuesFromText(pagePayload.text, request.title || undefined);
          Object.assign(mergedValues, pageValues);
        }
        if (this.hasEnoughMetrics(mergedValues)) break;
      } catch (error: any) {
        SysLogService.warn(`[StudioDomAnalytics] DOM scrape failed for ${url}: ${error.message}`);
      }
    }

    return JSON.stringify({ values: mergedValues, pages } satisfies StudioDomPayload);
  }

  public static extractValuesFromText(text: string, expectedTitle?: string): Record<string, number | string | boolean> {
    const normalized = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
    const lines = normalized
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);

    const values: Record<string, number | string | boolean> = {};
    const textForRegex = lines.join('\n');
    const scope = this.titleScopedText(textForRegex, expectedTitle);

    this.assignFirstNumber(values, 'viewCount', [
      /(?:^|\n)\s*views?\s*\n\s*([0-9][0-9,.\s]*[kKmM]?)\s*(?:\n|$)/i
    ], scope);
    this.assignFirstNumber(values, 'commentCount', [
      /(?:^|\n)\s*comments?\s*\n\s*([0-9][0-9,.\s]*[kKmM]?)\s*(?:\n|$)/i
    ], scope);
    this.assignFirstNumber(values, 'likeCount', [
      /(?:^|\n)\s*likes?(?:\s*\(vs\.[^)]+\))?\s*\n\s*([0-9][0-9,.\s]*[kKmM]?)\s*(?:\n|$)/i
    ], scope);
    this.assignFirstNumber(values, 'averageViewPercentage', [
      /(?:average\s+percentage\s+viewed|average\s+view\s+percentage|average\s+viewed|APV)[\s\S]{0,80}?([0-9]+(?:\.[0-9]+)?)\s*%/i
    ], textForRegex);
    this.assignFirstNumber(values, 'retentionRate', [
      /(?:retention|audience\s+retention)[\s\S]{0,80}?([0-9]+(?:\.[0-9]+)?)\s*%/i
    ], textForRegex);
    this.assignFirstNumber(values, 'shortsFeedShare', [
      /(?:shorts\s+feed|shown\s+in\s+feed|feed)[\s\S]{0,80}?([0-9]+(?:\.[0-9]+)?)\s*%/i
    ], textForRegex);
    this.assignFirstNumber(values, 'firstHourVelocity', [
      /(?:first\s+hour|first\s+60\s+minutes|firstHourVelocity)[^\d\n]{0,80}([0-9][0-9,.\s]*[kKmM]?)/i
    ], textForRegex);
    this.assignFirstNumber(values, 'rewatchRatio', [
      /(?:rewatch|replay|loops?\s+per\s+viewer)[^\d\n]{0,80}([0-9]+(?:\.[0-9]+)?)/i
    ], textForRegex);

    const avd = this.extractDuration(textForRegex, [
      /(?:average\s+view\s+duration|avg\.\s+view\s+duration|AVD)[^\d\n]{0,40}((?:(?:\d+):)?\d{1,2}:\d{2}|\d{1,2}s)/i,
      /(?:average\s+view\s+duration|avg\.\s+view\s+duration|AVD)\s*\n\s*((?:(?:\d+):)?\d{1,2}:\d{2}|\d{1,2}s)/i
    ]);
    if (typeof avd === 'number') values.averageViewDurationSeconds = avd;

    const duration = this.extractDuration(textForRegex, [
      /(?:duration|video\s+duration)[^\d\n]{0,40}((?:(?:\d+):)?\d{1,2}:\d{2}|\d{1,2}s)/i,
      /(?:^|\n)\s*((?:(?:\d+):)?\d{1,2}:\d{2})\s+Your video(?:\n|$)/i
    ]);
    if (typeof duration === 'number') values.videoDurationSeconds = duration;

    if (typeof values.averageViewDurationSeconds === 'number' && typeof values.videoDurationSeconds === 'number' && values.videoDurationSeconds > 0) {
      values.averageViewPercentage = Number(((values.averageViewDurationSeconds / values.videoDurationSeconds) * 100).toFixed(2));
    }

    return values;
  }

  public static isUsableStudioText(text: string): boolean {
    const value = String(text || '');
    const hasMetricLabel = /(?:^|\n)\s*(views?|comments?|likes?|average\s+view\s+duration|average\s+percentage\s+viewed|shorts\s+feed)\s*(?:\n|$)/i.test(value);
    if (!hasMetricLabel) return false;
    const scriptPolluted = /ytcfg\.set|chunkedPrefetchResolvers|window\.ytcsi|thumbnailDetails/i.test(value);
    const errorOnly = /Oops,\s*something went wrong/i.test(value) && !hasMetricLabel;
    return !scriptPolluted && !errorOnly;
  }

  private parseRequest(prompt: string): StudioDomRequest {
    try {
      const parsed = JSON.parse(prompt);
      return parsed && typeof parsed === 'object' ? parsed : { id: 'unknown' };
    } catch {
      return { id: 'unknown' };
    }
  }

  private async readPageText(): Promise<{ url: string; title: string; text: string }> {
    if (!this.page) return { url: '', title: '', text: '' };
    return await this.page.evaluate(() => ({
      url: location.href,
      title: document.title,
      text: (document.body?.innerText || document.body?.textContent || '').replace(/\s+\n/g, '\n').trim()
    }));
  }

  private buildUrls(request: StudioDomRequest): string[] {
    const urls: string[] = [];
    if (request.youtubeVideoId) {
      urls.push(
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-overview/period-since_publish`,
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-reach_viewers/period-since_publish`,
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-engagement/period-since_publish`,
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-overview/period-default`,
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-engagement/period-default`,
        `https://studio.youtube.com/video/${request.youtubeVideoId}/analytics/tab-reach_viewers/period-default`
      );
    }

    const channelId = process.env.KAREN_AI_STUDIO_CHANNEL_ID || 'UCaVJw-mQc51X8WWssI1vjbg';
    urls.push(
      `https://studio.youtube.com/channel/${channelId}`,
      `https://studio.youtube.com/channel/${channelId}/analytics/tab-content/period-default`,
      `https://studio.youtube.com/channel/${channelId}/videos/short`
    );

    return Array.from(new Set(urls));
  }

  private hasEnoughMetrics(values: Record<string, number | string | boolean>): boolean {
    return typeof values.viewCount === 'number'
      && (
        typeof values.averageViewPercentage === 'number'
        || typeof values.averageViewDurationSeconds === 'number'
        || typeof values.commentCount === 'number'
      );
  }

  private static titleScopedText(text: string, expectedTitle?: string): string {
    if (!expectedTitle) return text;
    const probe = expectedTitle.toLowerCase().replace(/\s+/g, ' ').slice(0, 36);
    if (probe.length < 8) return text;
    const index = text.toLowerCase().indexOf(expectedTitle.toLowerCase());
    if (index < 0) return text;
    return text.slice(Math.max(0, index - 800), index + 2500);
  }

  private static assignFirstNumber(values: Record<string, number | string | boolean>, key: string, patterns: RegExp[], text: string): void {
    if (typeof values[key] === 'number') return;
    for (const pattern of patterns) {
      const match = text.match(pattern);
      const numberValue = this.toNumber(match?.[1]);
      if (typeof numberValue === 'number') {
        values[key] = numberValue;
        return;
      }
    }
  }

  private static extractDuration(text: string, patterns: RegExp[]): number | undefined {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      const duration = this.durationToSeconds(match?.[1]);
      if (typeof duration === 'number') return duration;
    }
    return undefined;
  }

  private static durationToSeconds(value: unknown): number | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim().toLowerCase();
    const secondsMatch = trimmed.match(/^(\d{1,3})s$/);
    if (secondsMatch) return Number(secondsMatch[1]);
    const parts = trimmed.split(':').map(part => Number(part));
    if (parts.some(part => !Number.isFinite(part))) return undefined;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return undefined;
  }

  private static toNumber(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'string') return undefined;
    const normalized = value.trim().replace(/,/g, '').replace(/\s+/g, '');
    const match = normalized.match(/^(\d+(?:\.\d+)?)([kKmM])?%?$/);
    if (!match) return undefined;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return undefined;
    const suffix = match[2]?.toLowerCase();
    if (suffix === 'k') return base * 1000;
    if (suffix === 'm') return base * 1_000_000;
    return base;
  }
}
