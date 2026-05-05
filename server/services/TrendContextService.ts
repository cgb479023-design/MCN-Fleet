import { TrendReport, TrendSensor } from '../../src/services/TrendSensor';
import { SysLogService } from './sysLogService';

export interface TrendContext {
  report: TrendReport;
  trendAlignment: number;
  summary: string;
}

interface CacheEntry {
  expiresAt: number;
  value: TrendReport;
}

export class TrendContextService {
  private static cache = new Map<string, CacheEntry>();
  private readonly cacheTtlMs = 15 * 60 * 1000;

  public async getContext(niche: string, candidateText: string = ''): Promise<TrendContext> {
    const report = await this.getTrendReport(niche);

    return {
      report,
      trendAlignment: this.estimateAlignment(candidateText || niche, report),
      summary: this.buildSummary(report)
    };
  }

  public estimateAlignment(candidateText: string, report: TrendReport): number {
    const haystack = this.normalize(candidateText);
    if (!haystack) return 0;

    const tokens = report.keywords
      .flatMap(keyword => this.normalize(keyword).split(' '))
      .filter(token => token.length >= 3);

    if (tokens.length === 0) return 0;

    const uniqueTokens = [...new Set(tokens)];
    const hits = uniqueTokens.filter(token => haystack.includes(token)).length;

    return Math.min(1, hits / Math.max(3, uniqueTokens.length * 0.4));
  }

  private async getTrendReport(niche: string): Promise<TrendReport> {
    const cacheKey = niche.trim().toLowerCase() || '__global__';
    const now = Date.now();
    const cached = TrendContextService.cache.get(cacheKey);

    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    try {
      const report = await TrendSensor.getTrendingKeywords(niche);
      TrendContextService.cache.set(cacheKey, {
        value: report,
        expiresAt: now + this.cacheTtlMs
      });
      return report;
    } catch (error: any) {
      SysLogService.warn(`[TrendContext] Trend fetch failed for "${niche || 'global'}": ${error.message}`);
      return {
        keywords: [],
        topTopics: [],
        timestamp: new Date().toISOString()
      };
    }
  }

  private buildSummary(report: TrendReport): string {
    if (report.keywords.length === 0) {
      return 'No live trend data available. Fall back to proven viral genes.';
    }

    return `Live trend signal @ ${report.timestamp}: ${report.keywords.slice(0, 5).join(', ')}`;
  }

  private normalize(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
}
