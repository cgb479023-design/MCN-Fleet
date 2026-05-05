import { describe, expect, it } from 'vitest';
import { ShortsMetadataContractService } from '../../server/services/ShortsMetadataContractService';

describe('ShortsMetadataContractService', () => {
  it('passes a complete Karen vs AI Shorts contract', () => {
    const result = ShortsMetadataContractService.validate({
      title: 'Wait for it... AI checkout snaps back 😱',
      description: [
        'A rude shopper slaps an unbranded self-checkout and gets splashed.',
        "Subscribe or you're next 🤖🎯",
        '#KarenvsAI #instantkarma #cctvfootage',
        'AI-generated satire comedy. Altered/synthetic content.'
      ].join('\n\n'),
      tags: JSON.stringify(['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice', 'self checkout']),
      playlists: JSON.stringify(['Karen vs AI Shorts', 'Instant Karma Fails']),
      alteredContent: 'YES',
      scheduledAtUtc: '2026-04-30T00:30:00.000Z'
    }, Date.parse('2026-04-29T12:00:00.000Z'));

    expect(result).toMatchObject({
      passed: true,
      reasons: []
    });
  });

  it('reports concrete missing metadata reasons', () => {
    const result = ShortsMetadataContractService.validate({
      title: 'Plain title',
      description: 'No disclosure',
      tags: 'Karen vs AI',
      playlists: 'Karen vs AI Shorts',
      alteredContent: 'NO',
      scheduledAtUtc: '2026-04-29T12:01:00.000Z'
    }, Date.parse('2026-04-29T12:00:00.000Z'));

    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual(expect.arrayContaining([
      'title_missing_visual_emoji',
      'altered_content_not_yes',
      'description_missing_cta',
      'missing_playlist:Instant Karma Fails',
      'schedule_not_future_safe'
    ]));
  });

  it('repairs incomplete rows into a passing Shorts contract', () => {
    const repair = ShortsMetadataContractService.repair({
      channelId: 'KAREN_AI',
      title: 'Plain checkout title',
      description: 'A rude shopper slaps a checkout screen.',
      tags: 'self checkout',
      playlists: '',
      alteredContent: 'NO'
    }, null, Date.parse('2026-04-29T12:00:00.000Z'));

    expect(repair.validation.passed).toBe(true);
    expect(repair.repaired.title.length).toBeLessThan(80);
    expect(repair.repaired.title).toMatch(/Wait for it/i);
    expect(JSON.parse(repair.repaired.tags)).toEqual(expect.arrayContaining(['Karen vs AI', 'instant karma', 'self checkout']));
    expect(JSON.parse(repair.repaired.playlists)).toEqual(['Karen vs AI Shorts', 'Instant Karma Fails']);
    expect(repair.repaired.alteredContent).toBe('YES');
    expect(repair.repaired.description).toContain("Subscribe or you're next");
    expect(Date.parse(repair.repaired.scheduledAtUtc)).toBeGreaterThan(Date.parse('2026-04-29T12:00:00.000Z'));
  });
});
