export interface DailyScheduleSignal {
  burstMode?: boolean;
  recommendedCadenceMinutes?: number;
}

export interface DailyScheduleSlot {
  scheduledDate: string;
  scheduledTime: string;
  scheduledAtUtc: string;
  timezone: string;
}

const DEFAULT_TIMEZONE = 'America/New_York';
const STANDARD_EST_SLOTS = [
  '01:30', '03:30', '05:30', '07:30', '09:30', '11:30',
  '13:30', '15:30', '17:30', '19:30', '21:30', '23:30'
];

export class DailyPublishScheduler {
  public static fromLocal(date: string, time: string, timezone: string = process.env.YOUTUBE_AUDIENCE_TIMEZONE || DEFAULT_TIMEZONE): DailyScheduleSlot | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return this.toSlot(this.zonedDateTimeToUtc(year, month, day, hour, minute, timezone), timezone);
  }

  public static fromUtc(date: Date, timezone: string = process.env.YOUTUBE_AUDIENCE_TIMEZONE || DEFAULT_TIMEZONE): DailyScheduleSlot {
    return this.toSlot(date, timezone);
  }

  public static nextSlot(db: any, channelId: string, signal: DailyScheduleSignal = {}): DailyScheduleSlot {
    const timezone = process.env.YOUTUBE_AUDIENCE_TIMEZONE || DEFAULT_TIMEZONE;
    
    // Auto-detect burst mode from environment if not explicitly signaled
    const isBurstEnv = ['1', 'true', 'yes'].includes(String(process.env.YOUTUBE_BURST_MODE || '').toLowerCase());
    const effectiveBurst = signal.burstMode ?? isBurstEnv;

    const occupied = this.futureOccupiedTimes(db, channelId);
    const minStart = new Date(Date.now() + 15 * 60_000);

    if (effectiveBurst) {
      const burstCadence = Number(process.env.YOUTUBE_BURST_CADENCE_MINUTES) || signal.recommendedCadenceMinutes || 120;
      return this.nextBurstSlot(timezone, minStart, occupied, burstCadence);
    }

    const count = this.standardDailyCount();
    const slots = STANDARD_EST_SLOTS.slice(0, count);
    for (let dayOffset = 0; dayOffset < 14; dayOffset += 1) {
      const day = this.addZonedDays(minStart, timezone, dayOffset);
      for (const time of slots) {
        const [hour, minute] = time.split(':').map(Number);
        const utc = this.zonedDateTimeToUtc(day.year, day.month, day.day, hour, minute, timezone);
        if (utc <= minStart) continue;
        if (this.isOccupied(utc, occupied)) continue;
        return this.toSlot(utc, timezone);
      }
    }

    return this.toSlot(new Date(minStart.getTime() + 24 * 60 * 60_000), timezone);
  }

  private static nextBurstSlot(timezone: string, minStart: Date, occupied: number[], cadenceMinutes: number): DailyScheduleSlot {
    const cadenceMs = Math.max(30, cadenceMinutes) * 60_000;
    let candidate = new Date(Math.ceil(minStart.getTime() / cadenceMs) * cadenceMs);
    for (let i = 0; i < 96; i += 1) {
      if (!this.isOccupied(candidate, occupied)) return this.toSlot(candidate, timezone);
      candidate = new Date(candidate.getTime() + cadenceMs);
    }
    return this.toSlot(candidate, timezone);
  }

  private static standardDailyCount(): number {
    const value = Number(process.env.YOUTUBE_STANDARD_DAILY_SHORTS || 12);
    if (!Number.isFinite(value)) return 6;
    return Math.min(12, Math.max(3, Math.round(value)));
  }

  private static futureOccupiedTimes(db: any, channelId: string): number[] {
    try {
      const rows = db.prepare(`
        SELECT scheduledAtUtc
        FROM manifests
        WHERE channelId = ?
          AND scheduledAtUtc IS NOT NULL
          AND COALESCE(status, '') NOT IN ('FAILED', 'UPLOAD_FAILED', 'GENERATION_FAILED')
      `).all(channelId) as Array<{ scheduledAtUtc?: string | null }>;
      return rows
        .map(row => Date.parse(String(row.scheduledAtUtc || '')))
        .filter(value => Number.isFinite(value) && value > Date.now() - 60 * 60_000);
    } catch {
      return [];
    }
  }

  private static isOccupied(candidate: Date, occupied: number[]): boolean {
    return occupied.some(value => Math.abs(value - candidate.getTime()) < 30 * 60_000);
  }

  private static toSlot(date: Date, timezone: string): DailyScheduleSlot {
    const parts = this.zonedParts(date, timezone);
    return {
      scheduledDate: `${parts.year}-${this.pad(parts.month)}-${this.pad(parts.day)}`,
      scheduledTime: `${this.pad(parts.hour)}:${this.pad(parts.minute)}`,
      scheduledAtUtc: date.toISOString(),
      timezone
    };
  }

  private static addZonedDays(date: Date, timezone: string, days: number): { year: number; month: number; day: number } {
    const parts = this.zonedParts(date, timezone);
    const noonUtc = this.zonedDateTimeToUtc(parts.year, parts.month, parts.day + days, 12, 0, timezone);
    return this.zonedParts(noonUtc, timezone);
  }

  private static zonedDateTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string): Date {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
    const parts = this.zonedParts(new Date(utcGuess), timezone);
    const zonedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    return new Date(utcGuess - (zonedAsUtc - utcGuess));
  }

  private static zonedParts(date: Date, timezone: string): { year: number; month: number; day: number; hour: number; minute: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: Number(map.hour) % 24,
      minute: Number(map.minute)
    };
  }

  private static pad(value: number): string {
    return String(value).padStart(2, '0');
  }
}
