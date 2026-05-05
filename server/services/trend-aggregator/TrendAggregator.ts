// server/services/trend-aggregator/TrendAggregator.ts

import { TrendSource, NormalizedTrend, TrendQuery, ContentSuggestion, TrendFeedback } from './types';
import { GoogleTrendsAdapter } from './GoogleTrendsAdapter';
import { YouTubeAdapter } from './YouTubeAdapter';

export class TrendAggregator {
  private googleAdapter: GoogleTrendsAdapter;
  private youtubeAdapter: YouTubeAdapter;
  private feedbackLog: Map<string, TrendFeedback> = new Map();

  constructor(config: { youtubeApiKey?: string } = {}) {
    this.googleAdapter = new GoogleTrendsAdapter();
    this.youtubeAdapter = new YouTubeAdapter(config.youtubeApiKey || '');
  }

  /**
   * 核心方法：聚合多平台趋势数据
   */
  async aggregateTrends(query: TrendQuery): Promise<NormalizedTrend[]> {
    console.log('[TrendAggregator] Fetching from platforms:', query.platforms);

    // 并行获取各平台数据
    const fetchPromises = query.platforms.map(platform => {
      switch (platform) {
        case 'google-trends':
          return this.googleAdapter.fetchTrends();
        case 'youtube':
          return this.youtubeAdapter.fetchTrends();
        case 'douyin':
        case 'tiktok':
          // MVP 阶段暂不实现
          console.warn(`[TrendAggregator] ${platform} not implemented yet`);
          return Promise.resolve([]);
        default:
          return Promise.resolve([]);
      }
    });

    const results = await Promise.allSettled(fetchPromises);

    // 合并所有平台数据
    const allTrends: TrendSource[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        allTrends.push(...result.value);
      } else {
        console.error(`[TrendAggregator] Platform ${query.platforms[index]} failed:`, result.reason);
      }
    });

    console.log(`[TrendAggregator] Total trends collected: ${allTrends.length}`);

    // 归一化并聚合
    const normalized = this.normalizeAndAggregate(allTrends, query);

    // 应用过滤条件
    return normalized.filter(trend => {
      if (query.categories && query.categories.length > 0) {
        if (!query.categories.includes(trend.category)) return false;
      }
      if (query.minScore && trend.score < query.minScore) return false;
      return true;
    });
  }

  /**
   * 生成内容建议（趋势 → 内容关联）
   */
  generateContentSuggestions(trend: NormalizedTrend): ContentSuggestion[] {
    const suggestions: ContentSuggestion[] = [];

    // 策略 1：直接跟进
    suggestions.push({
      id: `${trend.id}-direct`,
      title: `跟热点：${trend.keywords.join(', ')}`,
      angle: '直接跟进趋势，快速制作发布',
      estimatedReach: trend.score * 1000,
      confidence: 0.6,
      rationale: '趋势热度高，但竞争也激烈。适合已有制作能力的快速响应。'
    });

    // 策略 2：角度差异化
    suggestions.push({
      id: `${trend.id}-angle`,
      title: `差异化角度解读${trend.keywords[0]}`,
      angle: '找到趋势的独特切入点，避免同质化',
      estimatedReach: trend.score * 800,
      confidence: 0.7,
      rationale: '差异化内容长期价值更高，更容易建立品牌认知。'
    });

    // 策略 3：深度分析
    suggestions.push({
      id: `${trend.id}-deep`,
      title: `${trend.keywords[0]} 深度解析`,
      angle: '从现象到本质的深度内容，建立专业形象',
      estimatedReach: trend.score * 500,
      confidence: 0.8,
      rationale: '深度内容长尾效应明显，发布后 1-2 周仍可能有流量。'
    });

    return suggestions;
  }

  /**
   * 记录反馈（趋势预测 → 实际采用 → 结果）
   */
  recordFeedback(feedback: TrendFeedback): void {
    this.feedbackLog.set(`${feedback.trendId}-${Date.now()}`, feedback);
    console.log('[TrendAggregator] Feedback recorded:', {
      trendId: feedback.trendId,
      adopted: feedback.adopted,
      predictedViews: feedback.predictedViews,
      actualViews: feedback.actualViews
    });
  }

  /**
   * 获取趋势预测准确率（用于模型迭代）
   */
  getPredictionAccuracy(): { accuracy: number; sampleSize: number } {
    const adoptedFeedback = Array.from(this.feedbackLog.values()).filter(f => f.adopted && f.actualViews);

    if (adoptedFeedback.length === 0) {
      return { accuracy: 0, sampleSize: 0 };
    }

    let totalError = 0;
    adoptedFeedback.forEach(f => {
      const error = Math.abs(f.actualViews! - f.predictedViews) / f.predictedViews;
      totalError += error;
    });

    const avgError = totalError / adoptedFeedback.length;
    const accuracy = Math.max(0, 1 - avgError);

    return {
      accuracy: Math.round(accuracy * 100),
      sampleSize: adoptedFeedback.length
    };
  }

  // ─── 私有方法 ───

  private normalizeAndAggregate(trends: TrendSource[], _query: TrendQuery): NormalizedTrend[] {
    // 按关键词分组聚合
    const trendMap = new Map<string, NormalizedTrend>();

    trends.forEach(trend => {
      const keywords = this.extractKeywords(trend.title);
      const key = keywords.sort().join('|');

      if (!trendMap.has(key)) {
        trendMap.set(key, {
          id: `trend-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          keywords,
          category: trend.category,
          score: trend.heatIndex,
          velocity: 'rising',
          platforms: [trend],
          contentSuggestions: [],
          createdAt: new Date()
        });
      } else {
        const existing = trendMap.get(key)!;
        existing.platforms.push(trend);
        // 多平台交叉验证，提高分数
        existing.score = Math.min(100, existing.score + trend.heatIndex * 0.3);
      }
    });

    // 为每个趋势生成内容建议
    const normalized = Array.from(trendMap.values());
    normalized.forEach(trend => {
      trend.contentSuggestions = this.generateContentSuggestions(trend);
    });

    // 按分数排序
    return normalized.sort((a, b) => b.score - a.score);
  }

  private extractKeywords(title: string): string[] {
    // 简化的关键词提取
    // MVP: 直接分词，生产环境应使用 NLP
    return title
      .toLowerCase()
      .split(/[\s,|]+/)
      .filter(word => word.length > 2)
      .slice(0, 5);
  }
}
