import { describe, expect, it } from 'vitest';
import { ClosedLoopEvolutionService } from '../../server/services/ClosedLoopEvolutionService';

describe('ClosedLoopEvolutionService', () => {
  it('normalizes Ask Studio numeric signal text', () => {
    const service = new ClosedLoopEvolutionService();
    const snapshot = service.normalizeAskStudioResponse(
      'videoPerformance',
      'Ask Studio says: algorithm score is 0.73, average view percentage is 73%, first 3s hold 88%, completion 61%. AI can make mistakes.'
    );

    expect(snapshot.status).toBe('COLLECTED');
    expect(snapshot.values.algorithmScore).toBe(0.73);
    expect(snapshot.values.averageViewPercentage).toBe(73);
    expect(snapshot.numericValue).toBe(0.73);
  });

  it('detects extreme signal and burst cadence', () => {
    const service = new ClosedLoopEvolutionService();
    const signal = service.evaluateDecisionSignals([
      service.normalizeAskStudioResponse('trafficAudience', '{"firstHourVelocity": 1300, "shortsFeedShare": 0.95}'),
      service.normalizeAskStudioResponse('videoPerformance', '{"algorithmScore": 0.82, "apv": 0.85, "hasExtremeApv": true}'),
      service.normalizeAskStudioResponse('channelOverview', '{"views": 5000, "lifecycleStage": "VIRAL"}')
    ]);

    expect(signal.signalLevel).toBe('EXTREME');
    expect(signal.burstMode).toBe(true);
    expect(signal.recommendedCadenceMinutes).toBe(120);
    expect(signal.lifecycleStage).toBe('VIRAL');
  });

  it('repairs plan JSON and enforces title/safety constraints', () => {
    const service = new ClosedLoopEvolutionService();
    const task = service.parseAndConstrainPlan(
      `{
        title: "Wait! This title is intentionally much longer than the YouTube Shorts eighty character ceiling and must be clipped",
        description: "desc",
        pinnedComment: "comment",
        preferredPlatform: "googleflow",
        videoPrompt: "Spider-Man watches a CCTV moment",
        tags: "ai,shorts,karen",
      }`,
      {
        preferredPlatform: 'googleflow',
        signal: {
          signalLevel: 'HIGH',
          burstMode: false,
          apv: 1.2,
          rewatchRatio: 0.3,
          firstHourVelocity: 200,
          vphBaselineRatio: 1,
          shortsFeedShare: 0.2,
          viralPotential: 0.7,
          recommendedCadenceMinutes: 360,
          burstUntil: null,
          burstExitVphBaselineRatio: 1.5,
          reason: 'test'
        }
      }
    );

    expect(task.title.length).toBeLessThan(80);
    expect(task.videoPrompt).not.toMatch(/Spider-Man/i);
    expect(task.title).toMatch(/Wait|AI|karma|fail/i);
    expect(task.tags).toEqual([
      'Karen vs AI',
      'instant karma',
      'cctv footage',
      'AI fails',
      'funny shorts',
      'justice',
      'ai',
      'shorts',
      'karen'
    ]);
    expect(task.playlists).toEqual(['Karen vs AI Shorts', 'Instant Karma Fails']);
    expect(task.description).toContain("Subscribe or you're next");
    expect(task.description).toContain('#KarenvsAI');
    expect(task.alteredContent).toBe('YES');
    expect(task.scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(task.scheduledTime).toMatch(/^\d{2}:\d{2}$/);
  });
});
