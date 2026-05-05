import { AskStudioAgent } from './askStudioAgent';
import { AIProviderFactory } from './AIProviderFactory';
import { SysLogService } from './sysLogService';
import type { Telemetry } from './sensoryObserver';
import { StudioDomAnalyticsAgent } from './StudioDomAnalyticsAgent';

export interface StudioAnalyticsManifest {
  id: string;
  title?: string | null;
  youtubeUrl?: string | null;
  youtubeVideoId?: string | null;
  publishedAt?: number | null;
}

export interface StudioAnalyticsResult {
  telemetry: Telemetry;
  rawResponse: string;
  values: Record<string, number | string | boolean>;
}

export class StudioAnalyticsService {
  public async collectForManifest(manifest: StudioAnalyticsManifest): Promise<StudioAnalyticsResult | null> {
    if (process.env.ENABLE_STUDIO_ANALYTICS === 'false') {
      return null;
    }

    const domResult = await this.collectDomForManifest(manifest);
    if (domResult) return domResult;

    const agent = new AskStudioAgent();
    try {
      const prompt = this.buildPrompt(manifest);
      const rawResponse = await this.withTimeout(
        agent.executePrompt(prompt),
        this.timeoutMs(),
        `Ask Studio metrics timed out for ${manifest.id}`
      );
      if (AIProviderFactory.isControlledFallbackResponse(rawResponse)) {
        SysLogService.warn(`[StudioAnalytics] Ask Studio returned controlled fallback for ${manifest.id}; ignoring Studio metrics.`);
        return null;
      }
      const values = StudioAnalyticsService.extractValues(rawResponse);
      const telemetry = StudioAnalyticsService.toTelemetry(values, manifest.publishedAt);
      if (!telemetry) {
        SysLogService.warn(`[StudioAnalytics] Ask Studio returned no usable metrics for ${manifest.id}.`);
        return null;
      }

      SysLogService.info(
        `[StudioAnalytics] Collected Studio metrics for ${manifest.id}: views=${telemetry.viewCount}, APV=${telemetry.realApv.toFixed(2)}, retention=${telemetry.retentionRate?.toFixed(2) ?? 'n/a'}`
      );
      return { telemetry, rawResponse, values };
    } catch (error: any) {
      SysLogService.warn(`[StudioAnalytics] Studio metric collection failed for ${manifest.id}: ${error.message}`);
      return null;
    } finally {
      await agent.cleanup().catch(() => undefined);
    }
  }

  private async collectDomForManifest(manifest: StudioAnalyticsManifest): Promise<StudioAnalyticsResult | null> {
    if (process.env.ENABLE_STUDIO_DOM_ANALYTICS === 'false') {
      return null;
    }

    const agent = new StudioDomAnalyticsAgent();
    try {
      const rawResponse = await this.withTimeout(
        agent.executePrompt(JSON.stringify(manifest)),
        this.domTimeoutMs(),
        `Studio DOM metrics timed out for ${manifest.id}`
      );
      const payload = StudioAnalyticsService.extractJson(rawResponse);
      const values = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload.values || {}) as Record<string, number | string | boolean>
        : {};
      const telemetry = StudioAnalyticsService.toTelemetry(values, manifest.publishedAt, 'STUDIO_ANALYTICS');
      if (!telemetry) {
        SysLogService.warn(`[StudioAnalytics] Studio DOM returned no usable metrics for ${manifest.id}.`);
        return null;
      }

      SysLogService.info(
        `[StudioAnalytics] Collected Studio DOM metrics for ${manifest.id}: views=${telemetry.viewCount}, APV=${telemetry.realApv.toFixed(2)}, retention=${telemetry.retentionRate?.toFixed(2) ?? 'n/a'}`
      );
      return { telemetry, rawResponse, values };
    } catch (error: any) {
      SysLogService.warn(`[StudioAnalytics] Studio DOM metric collection failed for ${manifest.id}: ${error.message}`);
      return null;
    } finally {
      await agent.cleanup().catch(() => undefined);
    }
  }

  private buildPrompt(manifest: StudioAnalyticsManifest): string {
    return [
      'Return JSON only, no markdown.',
      `For this exact YouTube Short, extract current YouTube Studio analytics: title="${manifest.title || 'unknown'}", url="${manifest.youtubeUrl || 'unknown'}", videoId="${manifest.youtubeVideoId || 'unknown'}".`,
      'Required numeric fields: viewCount, likeCount, commentCount, videoDurationSeconds, averageViewPercentage, retentionRate, first3sHold, completionRate, firstHourVelocity, shortsFeedShare, rewatchRatio.',
      'Use percentages as numbers from 0 to 100 and rewatchRatio as a decimal. Omit unavailable metrics; never guess.'
    ].join(' ');
  }

  private timeoutMs(): number {
    const value = Number(process.env.STUDIO_ANALYTICS_TIMEOUT_MS || 150_000);
    return Number.isFinite(value) && value > 0 ? value : 150_000;
  }

  private domTimeoutMs(): number {
    const value = Number(process.env.STUDIO_DOM_ANALYTICS_TIMEOUT_MS || 90_000);
    return Number.isFinite(value) && value > 0 ? value : 90_000;
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timer: NodeJS.Timeout | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public static extractValues(rawResponse: string): Record<string, number | string | boolean> {
    const cleaned = String(rawResponse || '')
      .replace(/```(?:json)?|```/gi, '')
      .trim();
    const json = this.extractJson(cleaned);
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      return Object.fromEntries(
        Object.entries(json).map(([key, value]) => [
          key,
          typeof value === 'number' || typeof value === 'boolean'
            ? value
            : this.toNumber(value) ?? String(value)
        ])
      );
    }

    const values: Record<string, number | string | boolean> = {};
    const patterns: Array<[string, RegExp]> = [
      ['viewCount', /(?:views?|viewCount)[^0-9]*(\d+(?:[,.]\d+)?(?:\s*[kKmM])?)/i],
      ['likeCount', /(?:likes?|likeCount)[^0-9]*(\d+(?:[,.]\d+)?(?:\s*[kKmM])?)/i],
      ['commentCount', /(?:comments?|commentCount)[^0-9]*(\d+(?:[,.]\d+)?(?:\s*[kKmM])?)/i],
      ['averageViewPercentage', /(?:average\s*view\s*percentage|APV|average\s*viewed)[^0-9]*(\d+(?:\.\d+)?)\s*%?/i],
      ['retentionRate', /(?:retention\s*rate|retention)[^0-9]*(\d+(?:\.\d+)?)\s*%?/i],
      ['first3sHold', /(?:first\s*3s|3\s*second|first3sHold)[^0-9]*(\d+(?:\.\d+)?)\s*%?/i],
      ['completionRate', /(?:completion\s*rate|completion)[^0-9]*(\d+(?:\.\d+)?)\s*%?/i],
      ['firstHourVelocity', /(?:first\s*hour\s*velocity|first\s*hour\s*views|firstHourVelocity)[^0-9]*(\d+(?:[,.]\d+)?(?:\s*[kKmM])?)/i],
      ['shortsFeedShare', /(?:shorts\s*feed\s*share|shortsFeedShare|shorts\s*feed)[^0-9]*(\d+(?:\.\d+)?)\s*%?/i],
      ['rewatchRatio', /(?:rewatch\s*ratio|rewatchRatio|loops?\s*per\s*viewer)[^0-9]*(\d+(?:\.\d+)?)/i],
      ['videoDurationSeconds', /(?:duration|videoDurationSeconds)[^0-9]*(\d+(?:\.\d+)?)\s*s/i]
    ];

    for (const [key, pattern] of patterns) {
      const match = cleaned.match(pattern);
      const numeric = this.toNumber(match?.[1]);
      if (typeof numeric === 'number') values[key] = numeric;
    }
    return values;
  }

  public static toTelemetry(
    values: Record<string, number | string | boolean>,
    publishedAt?: number | null,
    source: Telemetry['source'] = 'STUDIO_ASK_AI'
  ): Telemetry | null {
    const viewCount = Math.max(0, Math.round(this.asNumber(values.viewCount ?? values.views, 0)));
    const likeCount = Math.max(0, Math.round(this.asNumber(values.likeCount ?? values.likes, 0)));
    const commentCount = Math.max(0, Math.round(this.asNumber(values.commentCount ?? values.comments, 0)));
    const averageViewDurationSeconds = this.asNumber(values.averageViewDurationSeconds, 0);
    let averageViewPercentage = this.asNumber(values.averageViewPercentage ?? values.apv, 0);
    const retentionRate = this.normalizeRatio(values.retentionRate ?? values.averageViewPercentage);
    const first3sHold = this.normalizeRatio(values.first3sHold);
    const completionRate = this.normalizeRatio(values.completionRate);
    const shortsFeedShare = this.normalizeRatio(values.shortsFeedShare ?? values.ShortsFeedShare);
    const rewatchRatio = this.asNumber(values.rewatchRatio, 0);
    const firstHourVelocity = this.asNumber(values.firstHourVelocity, 0);
    const videoDurationSeconds = Math.max(0, Math.round(this.asNumber(values.videoDurationSeconds, 0)));
    if (averageViewPercentage <= 0 && averageViewDurationSeconds > 0 && videoDurationSeconds > 0) {
      averageViewPercentage = Number(((averageViewDurationSeconds / videoDurationSeconds) * 100).toFixed(2));
    }
    const availableMetricCount = [
      viewCount > 0,
      likeCount > 0,
      commentCount > 0,
      averageViewPercentage > 0,
      averageViewDurationSeconds > 0,
      typeof retentionRate === 'number',
      typeof first3sHold === 'number',
      typeof completionRate === 'number',
      typeof shortsFeedShare === 'number',
      rewatchRatio > 0,
      firstHourVelocity > 0
    ].filter(Boolean).length;

    if (availableMetricCount === 0) return null;

    const ageHours = publishedAt ? Math.max(0, (Date.now() - publishedAt) / 3_600_000) : 0;
    const confidence = Math.min(1, Number(((availableMetricCount / 10) * 0.7 + Math.min(1, ageHours / 6) * 0.3).toFixed(3)));
    const realApv = averageViewPercentage > 0
      ? averageViewPercentage / 100
      : (viewCount / 1000) + (commentCount / 10) + (likeCount / 200);

    return {
      viewCount,
      commentCount,
      likeCount,
      videoDurationSeconds,
      realApv,
      timestamp: Date.now(),
      source,
      retentionRate,
      avdPercent: averageViewPercentage || undefined,
      first3sHold,
      completionRate,
      firstHourVelocity: firstHourVelocity || undefined,
      shortsFeedShare,
      rewatchRatio: rewatchRatio || undefined,
      studioMetricConfidence: confidence,
    };
  }

  public static extractJson(text: string): any | null {
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first < 0 || last <= first) return null;
    const candidate = text.slice(first, last + 1)
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  }

  private static normalizeRatio(value: unknown): number | undefined {
    const numberValue = this.toNumber(value);
    if (typeof numberValue !== 'number') return undefined;
    return Math.max(0, Math.min(1, numberValue > 1 ? numberValue / 100 : numberValue));
  }

  private static asNumber(value: unknown, fallback: number): number {
    return this.toNumber(value) ?? fallback;
  }

  private static toNumber(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'string') return undefined;
    const normalized = value.trim().replace(/,/g, '');
    const match = normalized.match(/^(\d+(?:\.\d+)?)(?:\s*([kKmM]))?%?$/);
    if (!match) return undefined;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return undefined;
    const suffix = match[2]?.toLowerCase();
    if (suffix === 'k') return base * 1000;
    if (suffix === 'm') return base * 1_000_000;
    return base;
  }
}
