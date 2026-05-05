import { describe, expect, it } from 'vitest';
import { LearningConfidenceService } from '../../server/services/LearningConfidenceService';

describe('LearningConfidenceService', () => {
  it('defers scoring when a published video has no reliable sample yet', () => {
    const result = LearningConfidenceService.evaluate({
      viewCount: 0,
      commentCount: 0,
      likeCount: 0,
      videoDurationSeconds: 9,
      realApv: 0,
      timestamp: Date.now(),
    }, Date.now());

    expect(result.sampleStatus).toBe('INSUFFICIENT_SAMPLE');
    expect(result.confidence).toBeLessThan(0.65);
  });

  it('allows scoring after enough views and age', () => {
    const result = LearningConfidenceService.evaluate({
      viewCount: 140,
      commentCount: 4,
      likeCount: 12,
      videoDurationSeconds: 9,
      realApv: 1.9,
      timestamp: Date.now(),
    }, Date.now() - 8 * 60 * 60 * 1000);

    expect(result.sampleStatus).toBe('SCORABLE');
    expect(result.confidence).toBe(1);
  });
});
