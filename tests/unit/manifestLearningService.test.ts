import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { DatabaseService } from '../../server/services/databaseService';
import { ManifestLearningService } from '../../server/services/ManifestLearningService';

vi.mock('../../server/services/sensoryObserver', () => ({
  SensoryObserver: class {
    async observe() {
      return {
        viewCount: 0,
        commentCount: 1,
        likeCount: 0,
        videoDurationSeconds: 9,
        realApv: 12,
        timestamp: Date.now(),
      };
    }
  },
}));

vi.mock('../../server/services/TrendContextService', () => ({
  TrendContextService: class {
    async getContext() {
      return {
        report: {
          keywords: ['Karen', 'AI', 'instant karma'],
          topTopics: [],
          timestamp: new Date().toISOString(),
        },
        trendAlignment: 0.2,
        summary: 'mock trend context',
      };
    }
  },
}));

describe('ManifestLearningService', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_manifest_learning.db');
  const originalStudioAnalyticsFlag = process.env.ENABLE_STUDIO_ANALYTICS;

  beforeEach(() => {
    process.env.ENABLE_STUDIO_ANALYTICS = 'false';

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
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY,
        name TEXT,
        niche TEXT,
        uploadFrequencyHours INTEGER,
        status TEXT
      );

      CREATE TABLE IF NOT EXISTS viral_genes (
        id TEXT PRIMARY KEY,
        sourceChannel TEXT,
        apv REAL,
        keywords TEXT,
        promptStructure TEXT,
        timestamp INTEGER
      );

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

      CREATE TABLE IF NOT EXISTS gene_fitness (
        geneId TEXT PRIMARY KEY,
        sourceChannel TEXT,
        status TEXT,
        failureReasons TEXT,
        selectionScore REAL,
        retentionScore REAL,
        lastApv REAL,
        lastRetentionRate REAL,
        lastTrendAlignment REAL,
        sampleSize INTEGER DEFAULT 0,
        confidence REAL DEFAULT 0,
        firstSeenAt INTEGER,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS manifests (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        title TEXT,
        description TEXT,
        pinnedComment TEXT,
        videoPath TEXT,
        youtubeUrl TEXT,
        status TEXT,
        publishedAt INTEGER,
        videoPrompt TEXT,
        sourceGeneId TEXT,
        genomeSignature TEXT,
        learningStatus TEXT,
        learningSampleStatus TEXT,
        learningConfidence REAL,
        learningSampleSize INTEGER,
        learningWindow TEXT,
        learningDueAt INTEGER,
        lastCheckedAt INTEGER,
        leaseUntil INTEGER,
        updatedAt INTEGER
      );
    `);

    db.prepare(`
      INSERT INTO channels (id, name, niche, uploadFrequencyHours, status)
      VALUES (?, ?, ?, ?, ?)
    `).run('KAREN_AI', 'Karen vs AI', 'AI satire shorts', 24, 'active');

    db.prepare(`
      INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'GENE_LOW_SAMPLE',
      'KAREN_AI',
      2.4,
      JSON.stringify(['Karen', 'AI']),
      'Fast CCTV hook with a safe slapstick payoff.',
      Date.now()
    );

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('GENE_LOW_SAMPLE', 'KAREN_AI', 'pruned', JSON.stringify(['old_low_hook']), 0.42, 0.4, 2.4, 0.3, 0.2, 0, 0, Date.now(), Date.now());

    db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, youtubeUrl, status,
        publishedAt, videoPrompt, sourceGeneId, learningStatus, leaseUntil
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'MANIFEST_LOW_SAMPLE',
      'KAREN_AI',
      'Wait! The machine snaps back',
      'AI-generated satire comedy.',
      'Wait! Which moment made you replay it?',
      'https://youtu.be/lowSample',
      'PUBLISHED',
      Date.now(),
      'CCTV footage, generic adult shopper, unbranded device, seamless loop.',
      'GENE_LOW_SAMPLE',
      'PROCESSING',
      Date.now() + 60_000
    );

    (DatabaseService as any).instance = db;
  });

  afterAll(() => {
    if (originalStudioAnalyticsFlag === undefined) {
      delete process.env.ENABLE_STUDIO_ANALYTICS;
    } else {
      process.env.ENABLE_STUDIO_ANALYTICS = originalStudioAnalyticsFlag;
    }

    const db = (DatabaseService as any).instance;
    if (db && typeof db.close === 'function') {
      try { db.close(); } catch { /* best-effort cleanup */ }
    }
    try { (DatabaseService as any).instance = undefined; } catch { /* best-effort cleanup */ }
  });

  it('defers manifest and gene scoring when the public sample is not reliable yet', async () => {
    const db = DatabaseService.getInstance();
    const manifest = db.prepare('SELECT * FROM manifests WHERE id = ?').get('MANIFEST_LOW_SAMPLE') as any;

    await new ManifestLearningService().observePublishedManifest(manifest);

    const updated = db.prepare('SELECT * FROM manifests WHERE id = ?').get('MANIFEST_LOW_SAMPLE') as any;
    const fitness = db.prepare('SELECT * FROM gene_fitness WHERE geneId = ?').get('GENE_LOW_SAMPLE') as any;
    const snapshot = db.prepare('SELECT * FROM retention_snapshots WHERE videoUrl = ?').get('https://youtu.be/lowSample') as any;
    const geneCount = db.prepare('SELECT COUNT(*) AS count FROM viral_genes').get() as { count: number };

    expect(updated.learningStatus).toBe('INSUFFICIENT_SAMPLE');
    expect(updated.learningSampleStatus).toBe('INSUFFICIENT_SAMPLE');
    expect(updated.learningDueAt).toBeGreaterThan(Date.now());
    expect(updated.leaseUntil).toBeNull();
    expect(fitness.status).toBe('testing');
    expect(fitness.sampleSize).toBe(0);
    expect(fitness.confidence).toBeLessThan(0.65);
    expect(snapshot.commentCount).toBe(1);
    expect(snapshot.telemetrySource).toBeNull();
    expect(geneCount.count).toBe(1);
  });
});
