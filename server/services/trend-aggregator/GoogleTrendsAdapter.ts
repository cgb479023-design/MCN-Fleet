// server/services/trend-aggregator/GoogleTrendsAdapter.ts

import { TrendSource } from './types';

export class GoogleTrendsAdapter {
  private cache: Map<string, { data: TrendSource[]; expiresAt: number }> = new Map();
  private readonly CACHE_TTL = 30 * 60 * 1000; // 30 分钟

  async fetchTrends(query: string = ''): Promise<TrendSource[]> {
    const cacheKey = `google-trends:${query}`;
    const cached = this.cache.get(cacheKey);

    if (cached && cached.expiresAt > Date.now()) {
      console.log('[GoogleTrends] Using cached data');
      return cached.data;
    }

    try {
      // 使用 pytrends 或 Google Trends RSS feed
      // MVP 阶段使用公开 RSS feed
      const trends = await this.fetchFromRSS();

      const normalized = trends.map(t => ({
        platform: 'google-trends' as const,
        title: t.title,
        category: t.category || 'general',
        heatIndex: this.normalizeScore(t.score),
        timestamp: new Date(t.date),
        url: t.url,
        metadata: {
          relatedQueries: t.relatedQueries || [],
          region: t.region || 'global'
        }
      }));

      // 写入缓存
      this.cache.set(cacheKey, {
        data: normalized,
        expiresAt: Date.now() + this.CACHE_TTL
      });

      return normalized;
    } catch (error) {
      console.error('[GoogleTrends] Fetch failed:', error);
      // 降级处理：返回空数组而非抛错
      return [];
    }
  }

  private async fetchFromRSS(): Promise<any[]> {
    // MVP: 使用 Google Trends RSS feed
    // 实际生产环境应使用 pytrends 或其他稳定 API
    const response = await fetch(
      'https://trends.google.com/trending/rss?geo=US',
      { signal: AbortSignal.timeout(5000) }
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const xml = await response.text();
    return this.parseRSSToTrends(xml);
  }

  private parseRSSToTrends(xml: string): any[] {
    // 简化的 RSS 解析器
    // 生产环境应使用 xml2js 或类似库
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];

    return items.slice(0, 20).map((item, index) => {
      const title = item.match(/<title>(.*?)<\/title>/)?.[1] || '';
      const url = item.match(/<link>(.*?)<\/link>/)?.[1] || '';
      const date = item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] || new Date().toISOString();

      return {
        title,
        url,
        date: new Date(date),
        score: 100 - (index * 5), // RSS 无分数，按排序位置归一化
        category: 'trending',
        relatedQueries: []
      };
    });
  }

  private normalizeScore(raw: number): number {
    // 归一化到 0-100
    return Math.max(0, Math.min(100, raw));
  }

  clearCache(): void {
    this.cache.clear();
  }
}
