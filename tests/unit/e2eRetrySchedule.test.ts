import { describe, expect, it } from 'vitest';
import { isRetryScheduled } from '../../scripts/e2e_full_pipeline';

describe('e2e_full_pipeline retry scheduling', () => {
  it('treats AUTH_REQUIRED retries as scheduled even after 3 attempts', () => {
    const row: any = {
      status: 'UPLOAD_FAILED',
      processingStatus: 'UPLOAD_RETRY_SCHEDULED',
      errorCategory: 'AUTH_REQUIRED',
      retryCount: 12,
      nextRetryAt: Date.now() + 60_000,
    };

    expect(isRetryScheduled(row)).toBe(true);
  });

  it('does not treat non-auth retries as scheduled after 3 attempts', () => {
    const row: any = {
      status: 'UPLOAD_FAILED',
      processingStatus: 'UPLOAD_RETRY_SCHEDULED',
      errorCategory: 'NETWORK',
      retryCount: 12,
      nextRetryAt: Date.now() + 60_000,
    };

    expect(isRetryScheduled(row)).toBe(false);
  });
});

