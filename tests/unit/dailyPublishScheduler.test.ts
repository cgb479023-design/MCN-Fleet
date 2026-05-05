import { afterEach, describe, expect, it, vi } from 'vitest';
import { DailyPublishScheduler } from '../../server/services/DailyPublishScheduler';

describe('DailyPublishScheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.YOUTUBE_STANDARD_DAILY_SHORTS;
  });

  it('maps New York local schedule to UTC', () => {
    const slot = DailyPublishScheduler.fromLocal('2026-04-29', '20:30', 'America/New_York');

    expect(slot).toMatchObject({
      scheduledDate: '2026-04-29',
      scheduledTime: '20:30',
      timezone: 'America/New_York'
    });
    expect(slot?.scheduledAtUtc).toBe('2026-04-30T00:30:00.000Z');
  });

  it('maps UTC instants back to New York audience schedule labels', () => {
    const slot = DailyPublishScheduler.fromUtc(new Date('2026-04-30T00:30:00.000Z'), 'America/New_York');

    expect(slot).toMatchObject({
      scheduledDate: '2026-04-29',
      scheduledTime: '20:30',
      scheduledAtUtc: '2026-04-30T00:30:00.000Z',
      timezone: 'America/New_York'
    });
  });

  it('returns standard Shorts slots in the configured audience timezone', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-29T10:00:00.000Z'));
    process.env.YOUTUBE_STANDARD_DAILY_SHORTS = '3';
    const db = {
      prepare: () => ({
        all: () => []
      })
    };
    const slot = DailyPublishScheduler.nextSlot(db, 'KAREN_AI', { burstMode: false });

    expect(slot.timezone).toBe('America/New_York');
    expect(slot.scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(slot.scheduledTime).toMatch(/^\d{2}:\d{2}$/);
    expect(Date.parse(slot.scheduledAtUtc)).toBeGreaterThan(Date.now());
  });

  it('uses two-hour cadence for burst slots', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-29T20:01:00.000Z'));
    const db = {
      prepare: () => ({
        all: () => []
      })
    };
    const slot = DailyPublishScheduler.nextSlot(db, 'KAREN_AI', {
      burstMode: true,
      recommendedCadenceMinutes: 120
    });

    expect(slot.timezone).toBe('America/New_York');
    expect(slot.scheduledAtUtc).toBe('2026-04-29T22:00:00.000Z');
  });
});
