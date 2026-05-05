import { describe, expect, it } from 'vitest';
import { ErrorSelfHealingService } from '../../server/services/ErrorSelfHealingService';

describe('ErrorSelfHealingService', () => {
  it('classifies platform saturation as retryable backoff', () => {
    const plan = ErrorSelfHealingService.classify('Generation failed: high traffic, try again later', 1);

    expect(plan.category).toBe('PLATFORM_BUSY');
    expect(plan.retryable).toBe(true);
    expect(plan.nextRetryAt).toBeTypeOf('number');
  });

  it('classifies auth failures as manual review', () => {
    const plan = ErrorSelfHealingService.classify('Sign in required before upload', 0);

    expect(plan.category).toBe('AUTH_REQUIRED');
    expect(plan.retryable).toBe(false);
    expect(plan.nextRetryAt).toBeNull();
  });

  it('does not schedule a fourth platform retry after the third failure', () => {
    const plan = ErrorSelfHealingService.classify('Generation failed: high traffic, try again later', 2);

    expect(plan.category).toBe('PLATFORM_BUSY');
    expect(plan.retryable).toBe(false);
    expect(plan.nextRetryAt).toBeNull();
  });
});
