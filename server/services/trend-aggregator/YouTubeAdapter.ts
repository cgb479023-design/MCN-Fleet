// server/services/trend-aggregator/YouTubeAdapter.ts

import { TrendSource } from './types';

export class YouTubeAdapter {
  private readonly apiKey: string;
  private cache: Map<string, { data: TrendSource[]; expiresAt: number }> = new Map();
  private readonly CACHE_TTL = 15 * 60 * 1000; // 15 分钟

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async fetchTrends(region: string = 'US'): Promise<TrendSource[]> {
    const cacheKey = `youtube:${region}`;
    const cached = this.cache.get(cacheKey);
    
    if (cached && cached.expiresAt > Date.now()) {
      console.log('[YouTube] Using cached data');
      return cached.data;
    }

    try {
      const trends = await this.fetchFromAPI(region);
      
      const normalized = trends.map(t => ({
        platform: 'youtube' as const,
        title: t.title,
        category: t.category,
        heatIndex: this.normalizeScore(t.viewCount, t.likeCount),
        timestamp: new Date(t.publishedAt),
        url: `https://youtube.com/watch?v=${t.videoId}`,
        metadata: {
          videoId: t.videoId,
          channelId: t.channelId,
          viewCount: t.viewCount,
          likeCount: t.likeCount,
          commentCount: t.commentCount,
          duration: t.duration
        }
      }));

      this.cache.set(cacheKey, {
        data: normalized,
        expiresAt: Date.now() + this.CACHE_TTL
      });

      return normalized;
    } catch (error) {
      console.error('[YouTube] Fetch failed:', error);
      return [];
    }
  }

  private async fetchFromAPI(region: string): Promise<any[]> {
    // YouTube Data API v3: 获取热门视频
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'snippet,statistics,contentDetails');
    url.searchParams.set('chart', 'mostPopular');
    url.searchParams.set('regionCode', region);
    url.searchParams.set('maxResults', '50');
    url.searchParams.set('key', this.apiKey);

    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error('YouTube API quota exceeded');
      }
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    return data.items || [];
  }

  private normalizeScore(viewCount: number, likeCount: number): number {
    // 简单加权算法：浏览量 70% + 点赞率 30%
    const likeRate = viewCount > 0 ? likeCount / viewCount : 0;
    const viewScore = Math.min(100, Math.log10(viewCount + 1) * 20);
    const likeScore = Math.min(100, likeRate * 1000);
    
    return Math.round(viewScore * 0.7 + likeScore * 0.3);
  }

  clearCache(): void {
    this.cache.clear();
  }
}
