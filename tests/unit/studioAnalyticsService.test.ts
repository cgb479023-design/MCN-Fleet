import { describe, expect, it } from 'vitest';
import { StudioAnalyticsService } from '../../server/services/StudioAnalyticsService';
import { StudioDomAnalyticsAgent } from '../../server/services/StudioDomAnalyticsAgent';

describe('StudioAnalyticsService', () => {
  it('normalizes Ask Studio JSON metrics into telemetry', () => {
    const values = StudioAnalyticsService.extractValues(`
      Here is the current data:
      {
        "viewCount": 1400,
        "likeCount": 72,
        "commentCount": 8,
        "videoDurationSeconds": 9,
        "averageViewPercentage": 84,
        "retentionRate": 76,
        "first3sHold": 91,
        "completionRate": 68,
        "firstHourVelocity": 1200,
        "shortsFeedShare": 92,
        "rewatchRatio": 1.18
      }
    `);
    const telemetry = StudioAnalyticsService.toTelemetry(values, Date.now() - 2 * 60 * 60 * 1000);

    expect(telemetry).toMatchObject({
      viewCount: 1400,
      likeCount: 72,
      commentCount: 8,
      videoDurationSeconds: 9,
      source: 'STUDIO_ASK_AI',
      realApv: 0.84,
      retentionRate: 0.76,
      first3sHold: 0.91,
      completionRate: 0.68,
      firstHourVelocity: 1200,
      shortsFeedShare: 0.92,
      rewatchRatio: 1.18,
    });
    expect(telemetry?.studioMetricConfidence).toBeGreaterThan(0.6);
  });

  it('extracts metric text when Ask Studio returns prose instead of JSON', () => {
    const values = StudioAnalyticsService.extractValues(
      'Views: 1.2K, Likes: 34, Comments: 5, APV 73%, retention 70%, first 3s 88%, completion 64%, Shorts Feed 91%, rewatch ratio 1.05, first hour velocity 900.'
    );
    const telemetry = StudioAnalyticsService.toTelemetry(values);

    expect(telemetry?.viewCount).toBe(1200);
    expect(telemetry?.likeCount).toBe(34);
    expect(telemetry?.commentCount).toBe(5);
    expect(telemetry?.realApv).toBe(0.73);
    expect(telemetry?.shortsFeedShare).toBe(0.91);
  });

  it('returns null when no usable metrics exist', () => {
    const telemetry = StudioAnalyticsService.toTelemetry({});
    expect(telemetry).toBeNull();
  });

  it('extracts visible YouTube Studio DOM metrics without Ask Studio', () => {
    const values = StudioDomAnalyticsAgent.extractValuesFromText(`
      Channel dashboard
      Latest video performance
      Wait! This glowing cube changes every second 😱
      Views
      4
      Comments
      1
      Likes
      0
      Average view duration
      0:10
      Average percentage viewed
      112.4%
      Shorts Feed
      91.5%
    `, 'Wait! This glowing cube changes every second 😱');
    const telemetry = StudioAnalyticsService.toTelemetry(values, Date.now() - 3_600_000, 'STUDIO_ANALYTICS');

    expect(values).toMatchObject({
      viewCount: 4,
      commentCount: 1,
      likeCount: 0,
      averageViewDurationSeconds: 10,
      averageViewPercentage: 112.4,
      shortsFeedShare: 91.5
    });
    expect(telemetry).toMatchObject({
      source: 'STUDIO_ANALYTICS',
      viewCount: 4,
      commentCount: 1,
      realApv: 1.124,
      shortsFeedShare: 0.915
    });
  });

  it('derives APV from Studio dashboard average view duration and video duration', () => {
    const values = StudioDomAnalyticsAgent.extractValuesFromText(`
      Channel dashboard
      Latest video performance
      0:09 Your video
      Wait! This glowing cube changes every second 馃槺
      Views
      8
      Comments
      2
      Likes
      1
      Average view duration
      0:09
    `, 'Wait! This glowing cube changes every second 馃槺');
    const telemetry = StudioAnalyticsService.toTelemetry(values, Date.now() - 10 * 60 * 60 * 1000, 'STUDIO_ANALYTICS');

    expect(values).toMatchObject({
      viewCount: 8,
      commentCount: 2,
      likeCount: 1,
      averageViewDurationSeconds: 9,
      videoDurationSeconds: 9,
      averageViewPercentage: 100
    });
    expect(telemetry).toMatchObject({
      source: 'STUDIO_ANALYTICS',
      viewCount: 8,
      videoDurationSeconds: 9,
      realApv: 1
    });
  });

  it('does not turn controlled Ask Studio fallback text into telemetry', () => {
    const values = StudioAnalyticsService.extractValues(
      '{"description":"Safe fallback plan generated because Ask Studio UI was unavailable.","viralData":"AskStudio fallback @ 2026-04-30T00:00:00.000Z"}'
    );

    expect(StudioAnalyticsService.toTelemetry(values)).toBeNull();
  });

  it('rejects script-polluted Studio error pages as DOM telemetry', () => {
    const text = `
      Close
      Oops, something went wrong.
      Retry
      ytcfg.set({"CSI_SERVICE_NAME":"youtube_creator_studio"})
      "commentCount":1418046532
      thumbnailDetails
    `;

    expect(StudioDomAnalyticsAgent.isUsableStudioText(text)).toBe(false);
    expect(StudioDomAnalyticsAgent.extractValuesFromText(text)).toEqual({});
  });
});
