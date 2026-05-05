import { DailyPublishScheduler } from './DailyPublishScheduler';

export interface ShortsMetadataContractResult {
  passed: boolean;
  reasons: string[];
  tags: string[];
  playlists: string[];
}

export interface ShortsMetadataRepairResult {
  repaired: Record<string, string>;
  changedFields: string[];
  validation: ShortsMetadataContractResult;
}

export class ShortsMetadataContractService {
  public static readonly requiredTags = ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'];
  public static readonly requiredPlaylists = ['Karen vs AI Shorts', 'Instant Karma Fails'];

  public static validate(row: Record<string, any>, now: number = Date.now()): ShortsMetadataContractResult {
    const reasons: string[] = [];
    const tags = this.parseList(row.tags);
    const playlists = this.parseList(row.playlists);
    const title = String(row.title || '').trim();
    const description = String(row.description || '').trim();
    const alteredContent = String(row.alteredContent || '').toUpperCase();

    if (!title) reasons.push('title_missing');
    if (title.length > 80) reasons.push('title_over_80_chars');
    if (!/[\u{1F300}-\u{1FAFF}]/u.test(title)) reasons.push('title_missing_visual_emoji');
    if (!/wait|caught|instant|karma|\bai\b|fail|shocking/i.test(title)) reasons.push('title_missing_suspense_signal');

    for (const tag of this.requiredTags) {
      if (!this.includesCaseInsensitive(tags, tag)) reasons.push(`missing_tag:${tag}`);
    }
    for (const playlist of this.requiredPlaylists) {
      if (!this.includesCaseInsensitive(playlists, playlist)) reasons.push(`missing_playlist:${playlist}`);
    }

    if (alteredContent !== 'YES') reasons.push('altered_content_not_yes');
    if (!description.includes("Subscribe or you're next")) reasons.push('description_missing_cta');
    if (!/AI-generated satire comedy|synthetic content|altered/i.test(description)) reasons.push('description_missing_ai_disclosure');

    const scheduledAt = this.resolveScheduledAt(row);
    if (!scheduledAt) {
      reasons.push('schedule_missing_or_invalid');
    } else if (scheduledAt <= now + 5 * 60_000) {
      reasons.push('schedule_not_future_safe');
    }

    return {
      passed: reasons.length === 0,
      reasons,
      tags,
      playlists
    };
  }

  public static repair(row: Record<string, any>, db?: any, now: number = Date.now()): ShortsMetadataRepairResult {
    const tags = this.repairTags(row.tags);
    const playlists = this.repairPlaylists(row.playlists);
    const schedule = this.repairSchedule(row, db, now);
    const title = this.repairTitle(row.title);
    const description = this.repairDescription(row.description, tags);
    const repaired = {
      title,
      description,
      tags: JSON.stringify(tags),
      playlists: JSON.stringify(playlists),
      alteredContent: 'YES',
      scheduledDate: schedule.scheduledDate,
      scheduledTime: schedule.scheduledTime,
      scheduledAtUtc: schedule.scheduledAtUtc
    };

    return {
      repaired,
      changedFields: this.changedFields(row, repaired),
      validation: this.validate(repaired, now)
    };
  }

  public static parseList(value: any): string[] {
    if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
    if (typeof value !== 'string' || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean);
    } catch {
      // fallback to comma split
    }
    return value.split(',').map(item => item.trim()).filter(Boolean);
  }

  private static includesCaseInsensitive(values: string[], expected: string): boolean {
    const normalized = expected.toLowerCase();
    return values.some(value => value.toLowerCase() === normalized);
  }

  private static repairTags(value: any): string[] {
    const existing = this.parseList(value)
      .map(tag => tag.replace(/^#/, '').trim())
      .filter(Boolean)
      .filter(tag => !this.requiredTags.some(required => required.toLowerCase() === tag.toLowerCase()));
    return [...new Set([...this.requiredTags, ...existing])].slice(0, 12);
  }

  private static changedFields(row: Record<string, any>, repaired: Record<string, string>): string[] {
    return Object.keys(repaired).filter((key) => {
      const previous = key === 'tags' || key === 'playlists'
        ? JSON.stringify(this.parseList(row[key]))
        : String(row[key] ?? '');
      return previous !== String(repaired[key] ?? '');
    });
  }

  private static repairPlaylists(value: any): string[] {
    const existing = this.parseList(value)
      .map(playlist => playlist.trim())
      .filter(Boolean)
      .filter(playlist => !this.requiredPlaylists.some(required => required.toLowerCase() === playlist.toLowerCase()));
    return [...new Set([...this.requiredPlaylists, ...existing])].slice(0, 3);
  }

  private static repairTitle(value: any): string {
    const normalized = String(value || 'AI checkout snaps back').replace(/\s+/g, ' ').trim();
    const suspense = /wait|caught|instant|karma|\bai\b|fail|shocking/i.test(normalized)
      ? normalized
      : `Wait for it... ${normalized}`;
    const withEmoji = /[\u{1F300}-\u{1FAFF}]/u.test(suspense) ? suspense : `${suspense} 😱`;
    return withEmoji.length <= 79 ? withEmoji : withEmoji.slice(0, 79).trim();
  }

  private static repairDescription(value: any, tags: string[]): string {
    const hook = String(value || 'A rude shopper triggers an unbranded AI device and gets instant karma.')
      .replace(/Subscribe or you're next[\s\S]*$/i, '')
      .replace(/AI-generated satire comedy[\s\S]*$/i, '')
      .trim() || 'A rude shopper triggers an unbranded AI device and gets instant karma.';
    const hashtags = tags.slice(0, 3).map(tag => `#${tag.replace(/[^a-zA-Z0-9]+/g, '')}`).join(' ');
    return [
      hook,
      "Subscribe or you're next 🤖🎯",
      hashtags,
      'AI-generated satire comedy. Altered/synthetic content.'
    ].join('\n\n');
  }

  private static repairSchedule(row: Record<string, any>, db: any, now: number): { scheduledDate: string; scheduledTime: string; scheduledAtUtc: string } {
    const scheduledAt = this.resolveScheduledAt(row);
    if (scheduledAt && scheduledAt > now + 5 * 60_000 && row.scheduledDate && row.scheduledTime && row.scheduledAtUtc) {
      return {
        scheduledDate: String(row.scheduledDate),
        scheduledTime: String(row.scheduledTime).slice(0, 5),
        scheduledAtUtc: String(row.scheduledAtUtc)
      };
    }

    if (db) return DailyPublishScheduler.nextSlot(db, String(row.channelId || 'KAREN_AI'), { burstMode: false });
    return DailyPublishScheduler.fromUtc(new Date(now + 30 * 60_000));
  }

  private static resolveScheduledAt(row: Record<string, any>): number | null {
    const utc = Date.parse(String(row.scheduledAtUtc || ''));
    if (Number.isFinite(utc)) return utc;
    if (!row.scheduledDate || !row.scheduledTime) return null;
    const local = Date.parse(`${row.scheduledDate}T${row.scheduledTime}`);
    return Number.isFinite(local) ? local : null;
  }
}
