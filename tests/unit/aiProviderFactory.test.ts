import { describe, expect, it } from 'vitest';
import { AIProviderFactory } from '../../server/services/AIProviderFactory';

describe('AIProviderFactory', () => {
  it('detects controlled fallback responses before they enter real planning', () => {
    expect(AIProviderFactory.isControlledFallbackResponse(
      '{"description":"Safe fallback plan generated because Ask Studio UI was unavailable.","viralData":"AskStudio fallback @ 2026-04-30T00:00:00.000Z"}'
    )).toBe(true);

    expect(AIProviderFactory.isControlledFallbackResponse(
      '{"title":"Wait! The robot gate reacts instantly","averageViewPercentage":74}'
    )).toBe(false);
  });
});
