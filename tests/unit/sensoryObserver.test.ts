import { describe, expect, it } from 'vitest';
import { SensoryObserver } from '../../server/services/sensoryObserver';

describe('SensoryObserver', () => {
  it('does not inflate public APV when the public view count is unavailable', () => {
    expect(SensoryObserver.computePublicApv(0, 0, 13108)).toBe(0);
  });

  it('computes public APV only when views are present', () => {
    expect(SensoryObserver.computePublicApv(1000, 10, 100)).toBe(2.5);
  });
});
