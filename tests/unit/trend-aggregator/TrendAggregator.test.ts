import { describe, it, expect, beforeEach } from 'vitest';
import { TrendAggregator } from '../../../server/services/trend-aggregator/TrendAggregator';

describe('TrendAggregator', () => {
  let aggregator: TrendAggregator;

  beforeEach(() => {
    aggregator = new TrendAggregator();
  });

  describe('aggregateTrends', () => {
    it('should return array without API keys', async () => {
      const trends = await aggregator.aggregateTrends({
        platforms: ['google-trends'],
        timeWindow: '24h'
      });
      expect(Array.isArray(trends)).toBe(true);
    });
  });

  describe('generateContentSuggestions', () => {
    it('should return 3 suggestions', () => {
      const mockTrend = {
        id: 'test-1',
        keywords: ['AI'],
        category: 'tech',
        score: 80,
        velocity: 'rising' as const,
        platforms: [],
        contentSuggestions: [],
        createdAt: new Date()
      };
      const suggestions = aggregator.generateContentSuggestions(mockTrend);
      expect(suggestions.length).toBe(3);
    });
  });

  describe('recordFeedback', () => {
    it('should track feedback and calculate accuracy', () => {
      aggregator.recordFeedback({
        trendId: 't1',
        adopted: true,
        predictedViews: 10000,
        actualViews: 9000
      });

      const accuracy = aggregator.getPredictionAccuracy();
      expect(accuracy.sampleSize).toBe(1);
    });
  });
});
