import { describe, it, expect } from 'vitest';
import { StrategyRouter } from '../../server/services/strategyRouter';

/**
 * StrategyRouter unit tests
 * Tests the APV-based decision logic: REWRITE / PROCEED / BOOST.
 */
describe('StrategyRouter', () => {
  describe('decide', () => {
    it('returns REWRITE when APV is below 1.1', () => {
      expect(StrategyRouter.decide(0.8)).toBe('REWRITE');
      expect(StrategyRouter.decide(1.0)).toBe('REWRITE');
      expect(StrategyRouter.decide(1.09)).toBe('REWRITE');
    });

    it('returns PROCEED when APV is between 1.1 and 1.5 with no retention data', () => {
      expect(StrategyRouter.decide(1.1)).toBe('PROCEED');
      expect(StrategyRouter.decide(1.3)).toBe('PROCEED');
      expect(StrategyRouter.decide(1.5)).toBe('PROCEED');
    });

    it('returns BOOST when APV exceeds 1.5', () => {
      expect(StrategyRouter.decide(1.51)).toBe('BOOST');
      expect(StrategyRouter.decide(2.0)).toBe('BOOST');
      expect(StrategyRouter.decide(5.0)).toBe('BOOST');
    });

    it('returns REWRITE when retention is below 0.42 even with good APV', () => {
      expect(StrategyRouter.decide(1.5, 0.30)).toBe('REWRITE');
      expect(StrategyRouter.decide(2.0, 0.41)).toBe('REWRITE');
    });

    it('returns BOOST when retention exceeds 0.68 (APV must still pass 1.1 floor)', () => {
      // APV < 1.1 → REWRITE regardless of retention (APV floor checked before retention boost)
      expect(StrategyRouter.decide(1.0, 0.70)).toBe('REWRITE');
      expect(StrategyRouter.decide(0.9, 0.80)).toBe('REWRITE');
      // APV >= 1.1 + retention > 0.68 → BOOST
      expect(StrategyRouter.decide(1.2, 0.70)).toBe('BOOST');
      expect(StrategyRouter.decide(1.1, 0.69)).toBe('BOOST');
    });

    it('returns PROCEED for mid-range APV with mid-range retention', () => {
      expect(StrategyRouter.decide(1.2, 0.50)).toBe('PROCEED');
      expect(StrategyRouter.decide(1.4, 0.60)).toBe('PROCEED');
    });

    it('handles undefined retention gracefully', () => {
      expect(StrategyRouter.decide(1.3, undefined)).toBe('PROCEED');
      expect(StrategyRouter.decide(0.5, undefined)).toBe('REWRITE');
      expect(StrategyRouter.decide(1.6, undefined)).toBe('BOOST');
    });
  });
});
