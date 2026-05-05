import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { DatabaseService } from '../../server/services/databaseService';
import { RetentionTelemetryService } from '../../server/services/RetentionTelemetryService';

describe('RetentionTelemetryService', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_retention_telemetry.db');

  beforeEach(() => {
    const existing = (DatabaseService as any).instance;
    if (existing && typeof existing.close === 'function') {
      try { existing.close(); } catch { /* best-effort cleanup */ }
    }

    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(testDbPath)) {
      try { fs.unlinkSync(testDbPath); } catch { /* Windows can retain short-lived WAL locks. */ }
    }

    const db = new Database(testDbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS retention_snapshots (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        videoUrl TEXT,
        retentionRate REAL,
        avdPercent REAL,
        first3sHold REAL,
        completionRate REAL,
        engagementVelocity REAL,
        likeRate REAL,
        commentRate REAL,
        trendAlignment REAL,
        genomeSignature TEXT,
        viewCount INTEGER,
        likeCount INTEGER,
        commentCount INTEGER,
        telemetrySource TEXT,
        firstHourVelocity REAL,
        shortsFeedShare REAL,
        rewatchRatio REAL,
        studioMetricConfidence REAL,
        rawTelemetryJson TEXT,
        createdAt INTEGER
      );
    `);
    (DatabaseService as any).instance = db;
  });

  afterAll(() => {
    const db = (DatabaseService as any).instance;
    if (db && typeof db.close === 'function') {
      try { db.close(); } catch { /* best-effort cleanup */ }
    }
    try { (DatabaseService as any).instance = undefined; } catch { /* best-effort cleanup */ }
  });

  it('prioritizes direct Studio retention fields over proxy-only estimates', () => {
    const snapshot = new RetentionTelemetryService().recordSnapshot(
      'KAREN_AI',
      'https://youtu.be/studioMetrics',
      {
        viewCount: 1000,
        likeCount: 50,
        commentCount: 10,
        videoDurationSeconds: 9,
        realApv: 0.84,
        timestamp: Date.now(),
        source: 'STUDIO_ASK_AI',
        retentionRate: 0.76,
        avdPercent: 84,
        first3sHold: 0.91,
        completionRate: 0.68,
        firstHourVelocity: 1200,
        shortsFeedShare: 0.93,
        rewatchRatio: 1.12,
        studioMetricConfidence: 0.82,
      },
      {
        hookWindowSeconds: 0.8,
        averageShotDurationSeconds: 2,
        cutFrequency: 'surge',
        introFps: 60,
        peakFps: 60,
        patternInterruptSecond: 1.2,
        payoffSecond: 6,
        keywordCluster: ['Karen', 'AI'],
        captionDensity: 'high',
        loopClosure: 'strict-match',
      },
      {
        score: 0.35,
        summary: 'low proxy curve',
        leadingSignals: [],
      },
      0.1
    );

    expect(snapshot.avdPercent).toBe(84);
    expect(snapshot.first3sHold).toBe(0.91);
    expect(snapshot.completionRate).toBe(0.68);
    expect(snapshot.retentionRate).toBeGreaterThan(0.6);
    expect(snapshot.telemetrySource).toBe('STUDIO_ASK_AI');
    expect(snapshot.firstHourVelocity).toBe(1200);
    expect(snapshot.shortsFeedShare).toBe(0.93);
    expect(snapshot.rewatchRatio).toBe(1.12);
  });
});
