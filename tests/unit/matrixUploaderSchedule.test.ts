import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatrixUploader } from '../../server/matrix/MatrixUploader';

describe('MatrixUploader schedule input', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-29T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives New York Studio fields from scheduledAtUtc when local fields are absent', () => {
    const uploader = new MatrixUploader('KAREN_AI') as any;
    const input = uploader.resolveScheduleInput(undefined, undefined, '2026-04-30T00:30:00.000Z');

    expect(input).toEqual({
      scheduledDate: '2026-04-29',
      scheduledTime: '20:30'
    });
  });

  it('does not schedule past UTC instants', () => {
    const uploader = new MatrixUploader('KAREN_AI') as any;
    const input = uploader.resolveScheduleInput(undefined, undefined, '2026-04-29T12:01:00.000Z');

    expect(input).toBeNull();
  });
});
