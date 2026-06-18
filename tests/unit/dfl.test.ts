import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { DatabaseService } from '../../server/services/databaseService';
import { DflLearningService } from '../../server/services/dflLearningService';
import { AutoPivotService } from '../../server/services/autoPivotService';

describe('DFL Learning & Auto-Pivot Engine', () => {
  const manifestId = `TEST_MANIFEST_${Date.now()}`;

  const cleanUp = () => {
    const db = DatabaseService.getInstance();
    db.prepare("DELETE FROM dfl_weights WHERE key IN ('theme:cctv', 'hook:visual_cue')").run();
    db.prepare("DELETE FROM dfl_predictions WHERE manifestId = ?").run(manifestId);
    db.prepare("DELETE FROM dfl_actuals WHERE manifestId = ?").run(manifestId);
    db.prepare("DELETE FROM dfl_comparisons WHERE manifestId = ?").run(manifestId);
    db.prepare("DELETE FROM manifests WHERE id = ?").run(manifestId);
  };

  beforeAll(() => {
    cleanUp();
    const db = DatabaseService.getInstance();
    // Insert mock channel and manifest to satisfy foreign key constraint
    db.prepare("INSERT OR IGNORE INTO channels (id, name) VALUES ('KAREN_AI', 'Karen AI')").run();
    db.prepare("INSERT OR IGNORE INTO manifests (id, channelId) VALUES (?, 'KAREN_AI')").run(manifestId);
  });

  afterAll(() => {
    cleanUp();
  });

  it('records predictions, actual performance and runs the learning loop', () => {
    const db = DatabaseService.getInstance();

    // 1. Record a simulated prediction
    DflLearningService.recordPrediction(
      manifestId,
      'cctv', // theme
      'visual_cue', // hookType
      1000, // predictedViews
      1.10, // predictedRetention (110%)
      0.08  // predictedCtr (8%)
    );

    // Verify prediction was recorded
    const pred = db.prepare('SELECT theme, hookType, predictedViews, predictedRetention, predictedCtr FROM dfl_predictions WHERE manifestId = ?').get(manifestId) as any;
    expect(pred).toBeDefined();
    expect(pred.theme).toBe('cctv');
    expect(pred.hookType).toBe('visual_cue');
    expect(pred.predictedViews).toBe(1000);
    expect(pred.predictedRetention).toBe(1.10);
    expect(pred.predictedCtr).toBe(0.08);

    // 2. Record actual performance with a high actual CTR of 15% (0.15)
    DflLearningService.recordActualPerformance(
      manifestId,
      1200, // actualViews
      1.30, // actualRetention
      0.15  // actualCtr (15%)
    );

    // Verify actual performance was recorded
    const actual = db.prepare('SELECT actualViews, actualRetention, actualCtr FROM dfl_actuals WHERE manifestId = ?').get(manifestId) as any;
    expect(actual).toBeDefined();
    expect(actual.actualViews).toBe(1200);
    expect(actual.actualRetention).toBe(1.30);
    expect(actual.actualCtr).toBe(0.15);

    // Verify comparison was generated
    const comp = db.prepare('SELECT viewsDelta, retentionDelta, ctrDelta, accuracyScore FROM dfl_comparisons WHERE manifestId = ?').get(manifestId) as any;
    expect(comp).toBeDefined();
    expect(comp.viewsDelta).toBe(200);
    expect(comp.retentionDelta).toBeCloseTo(0.20);
    expect(comp.ctrDelta).toBeCloseTo(0.07);
    expect(comp.accuracyScore).toBeGreaterThan(0.0);
    expect(comp.accuracyScore).toBeLessThanOrEqual(1.0);

    // Verify weights were updated (default initial weight is 0.05, learning rate is 0.2, new feedback is 0.15)
    // NewWeight = 0.05 + 0.2 * (0.15 - 0.05) = 0.07
    const themeWeight = db.prepare("SELECT weight, sampleSize FROM dfl_weights WHERE key = 'theme:cctv'").get() as any;
    expect(themeWeight).toBeDefined();
    expect(themeWeight.weight).toBeCloseTo(0.07);
    expect(themeWeight.sampleSize).toBe(1);

    const hookWeight = db.prepare("SELECT weight, sampleSize FROM dfl_weights WHERE key = 'hook:visual_cue'").get() as any;
    expect(hookWeight).toBeDefined();
    expect(hookWeight.weight).toBeCloseTo(0.07);
    expect(hookWeight.sampleSize).toBe(1);
  });

  it('correctly calculates CTR proxy from views, likes and comments', () => {
    // CTR proxy = (Likes/Views) * 0.8 + (Comments/Views) * 0.2, scaled by 1.5
    // 100 views, 10 likes, 5 comments
    // engagement ratio = (10/100)*0.8 + (5/100)*0.2 = 0.08 + 0.01 = 0.09
    // estimatedCtr = 0.09 * 1.5 = 0.135
    const ctr = AutoPivotService.calculateCtrProxy(100, 10, 5);
    expect(ctr).toBeCloseTo(0.135);
  });

  it('triggers Auto-Pivot when weights exceed the threshold', () => {
    const db = DatabaseService.getInstance();

    // Force weights of "theme:cctv" above 10% with at least 3 samples to satisfy assessment query
    db.prepare(`
      INSERT OR REPLACE INTO dfl_weights (key, weight, sampleSize, updatedAt)
      VALUES ('theme:cctv', 0.12, 3, ?)
    `).run(Math.floor(Date.now() / 1000));

    const rec = AutoPivotService.assessPivot();
    expect(rec.shouldPivot).toBe(true);
    expect(rec.targetTheme).toBe('cctv');
    expect(rec.weight).toBe(0.12);
    expect(rec.promptOverride).toContain('[CRITICAL PIVOT PROTOCOL TRIGGERED: CCTV]');
    expect(rec.promptOverride).toContain('grainy CCTV security camera');

    // Retrieve LLM strategy context prompt injection
    const context = DflLearningService.getStrategyContext();
    expect(context).toContain('=== DFL (DYNAMIC FEEDBACK LOOP) OPTIMIZATION CONTEXT ===');
    expect(context).toContain('cctv');
    expect(context).toContain('12.00%');
  });
});
