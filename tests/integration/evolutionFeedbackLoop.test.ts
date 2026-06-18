import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { ClosedLoopEvolutionService } from '../../server/services/ClosedLoopEvolutionService';
import { DatabaseService } from '../../server/services/databaseService';

describe('Evolution feedback loop', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_evolution_feedback.db');
  const originalFallbackFlag = process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE;

  beforeEach(() => {
    delete process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE;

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
        lastUploadTime INTEGER,
        status TEXT,
        survivalTier TEXT,
        parentId TEXT,
        birthTime INTEGER,
        geneticSoul TEXT,
        lifecycleState TEXT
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
        status TEXT,
        scheduledDate TEXT,
        scheduledTime TEXT,
        commentStatus TEXT,
        preferredPlatform TEXT,
        youtubeStatus TEXT,
        publishedAt INTEGER,
        workflowOwner TEXT,
        timestamp INTEGER,
        videoPrompt TEXT,
        localVideoPath TEXT,
        youtubeVideoId TEXT,
        youtubeUrl TEXT,
        scheduledAtUtc TEXT,
        processingStatus TEXT,
        uploadProgress INTEGER DEFAULT 0,
        ownerCommentStatus TEXT,
        pinnedCommentStatus TEXT,
        ghostCommentStatus TEXT,
        lastError TEXT,
        lastUploadError TEXT,
        lastCommentError TEXT,
        lastCheckedAt INTEGER,
        retryCount INTEGER DEFAULT 0,
        sourceGeneId TEXT,
        genomeSignature TEXT,
        learningStatus TEXT,
        learningSampleStatus TEXT,
        learningConfidence REAL,
        learningSampleSize INTEGER,
        learningWindow TEXT,
        learningDueAt INTEGER,
        assetQualityStatus TEXT,
        assetQualityJson TEXT,
        assetHash TEXT,
        errorCategory TEXT,
        nextRetryAt INTEGER,
        growthComplianceStatus TEXT,
        growthComplianceNotes TEXT,
        experimentId TEXT,
        experimentArm TEXT,
        tags TEXT,
        playlists TEXT,
        alteredContent TEXT,
        metadataContractStatus TEXT,
        metadataRepairJson TEXT,
        metadataRepairedAt INTEGER,
        updatedAt INTEGER,
        leaseUntil INTEGER,
        provenance TEXT,
        authTimestamp INTEGER,
        universeId TEXT,
        eventId TEXT,
        characterIds TEXT,
        episodeNumber INTEGER,
        canonical INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS evolution_runs (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        layer TEXT,
        status TEXT,
        signalLevel TEXT,
        burstMode INTEGER DEFAULT 0,
        apv REAL,
        rewatchRatio REAL,
        viralPotential REAL,
        recommendedCadenceMinutes INTEGER,
        manifestId TEXT,
        summaryJson TEXT,
        lastError TEXT,
        createdAt INTEGER,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS sense_snapshots (
        id TEXT PRIMARY KEY,
        runId TEXT,
        channelId TEXT,
        metricKey TEXT,
        prompt TEXT,
        rawResponse TEXT,
        normalizedJson TEXT,
        numericValue REAL,
        status TEXT,
        timestamp INTEGER
      );
    `);

    db.prepare(`
      INSERT INTO channels (id, name, niche, uploadFrequencyHours, status, survivalTier)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('EVOLVE_CH', 'Evolution Channel', 'AI Tech', 24, 'active', 'NORMAL');

    db.prepare(`
      INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'GENE_ELITE',
      'EVOLVE_CH',
      3.2,
      JSON.stringify(['AI', 'Tech', 'Retention']),
      'Use a fast AI reveal with a measurable before/after contrast.',
      Date.now()
    );

    db.prepare(`
      INSERT INTO retention_snapshots (
        id, channelId, videoUrl, retentionRate, avdPercent, first3sHold, completionRate,
        engagementVelocity, likeRate, commentRate, trendAlignment, genomeSignature,
        viewCount, likeCount, commentCount, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'RET_ELITE',
      'EVOLVE_CH',
      'https://youtu.be/evolve',
      0.76,
      82,
      0.88,
      0.7,
      0.5,
      0.02,
      0.01,
      0.8,
      '{"keywordCluster":["AI","Tech"]}',
      1000,
      20,
      10,
      Date.now()
    );

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('GENE_ELITE', 'EVOLVE_CH', 'elite', '[]', 0.82, 0.76, 3.2, 0.76, 0.8, 1000, 0.95, Date.now(), Date.now());

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('GENE_PRUNED', 'EVOLVE_CH', 'pruned', JSON.stringify(['low_hook']), 0.2, 0.3, 0.4, 0.25, 0.2, 1000, 0.9, Date.now(), Date.now());

    (DatabaseService as any).instance = db;
  });

  afterAll(() => {
    if (originalFallbackFlag === undefined) {
      delete process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE;
    } else {
      process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE = originalFallbackFlag;
    }

    const db = (DatabaseService as any).instance;
    if (db && typeof db.close === 'function') {
      try { db.close(); } catch { /* best-effort cleanup */ }
    }
    try { (DatabaseService as any).instance = undefined; } catch { /* best-effort cleanup */ }
  });

  it('persists selected gene and standard retention genome into the next manifest', async () => {
    const service = new ClosedLoopEvolutionService();
    const result = await service.runClosedLoop({
      channelId: 'EVOLVE_CH',
      preferredPlatform: 'googleflow',
      collectSense: false,
      createManifest: true,
      senseResponses: {
        firstHourVelocity: '{"firstHourVelocity": 1400}',
        audienceRetention: '{"averageViewPercentage": 84, "first3sHold": 91}',
        rewatchRatio: '{"rewatchRatio": 0.72}'
      },
      rawPlan: JSON.stringify({
        title: 'Wait! The machine answered instantly',
        description: 'A safe slapstick short.',
        pinnedComment: 'Wait! Did the ending loop catch you?',
        preferredPlatform: 'geminigen',
        videoPrompt: 'CCTV footage of a generic adult shopper tapping an unbranded self-checkout machine. The final frame matches the opening frame for a seamless loop. Photorealistic grainy low-fi vertical recording.',
        viralProtocol: {
          hookWindowSeconds: 0.8,
          patternInterruptSecond: 1.2,
          maxShotDurationSeconds: 2.5,
          payoffStartSecond: 4.5,
          payoffEndSecond: 7.5,
          totalDurationSeconds: 8.9,
          loopClosure: true,
          requiredAesthetic: 'CCTV footage',
          conflictType: 'Human vs Smart Device'
        },
        tags: ['AI'],
        playlists: ['Shorts'],
        alteredContent: 'YES',
        scheduledDate: null,
        scheduledTime: null
      })
    });

    const db = DatabaseService.getInstance();
    const manifest = db.prepare('SELECT * FROM manifests WHERE id = ?').get(result.manifestId) as any;
    const genome = JSON.parse(manifest.genomeSignature);

    expect(result.feedback.selectedGene?.id).toBe('GENE_ELITE');
    expect(manifest.sourceGeneId).toBe('GENE_ELITE');
    expect(manifest.experimentId).toMatch(/^EXP_EVOLVE_CH_/);
    expect(manifest.experimentArm).toBe('GENE_ELITE');
    expect(manifest.growthComplianceStatus).toBe('OWNER_ONLY');
    expect(manifest.metadataContractStatus).toBe('PASSED');
    expect(JSON.parse(manifest.metadataRepairJson).validation.passed).toBe(true);
    expect(genome).toMatchObject({
      cutFrequency: expect.any(String),
      keywordCluster: expect.any(Array),
      loopClosure: expect.any(String)
    });
    expect(genome.hookWindowSeconds).toBeTypeOf('number');
    expect(genome.hookWindowSeconds).toBe(0.8);
    expect(genome.patternInterruptSecond).toBe(1.2);
    expect(genome.payoffSecond).toBe(6);
    expect(manifest.videoPrompt).toContain('[RETENTION_GENOME]');
    expect(manifest.videoPrompt).toContain('[SOURCE_GENE GENE_ELITE]');
    expect(manifest.videoPrompt).toContain('[FAILURE_IMMUNITY]');
  });

  it('rejects controlled Ask Studio fallback sense data in real closed-loop collection', async () => {
    const service = new ClosedLoopEvolutionService();

    await expect(service.runClosedLoop({
      channelId: 'EVOLVE_CH',
      preferredPlatform: 'geminigen',
      collectSense: false,
      createManifest: false,
      senseResponses: {
        yppSprint: JSON.stringify({
          description: 'Safe fallback plan generated because Ask Studio UI was unavailable.',
          viralData: 'AskStudio fallback @ 2026-04-30T00:00:00.000Z'
        })
      },
      rawPlan: '{}'
    })).rejects.toThrow(/controlled Ask Studio fallback/i);

    const failed = DatabaseService.getInstance()
      .prepare('SELECT status, lastError FROM evolution_runs ORDER BY createdAt DESC LIMIT 1')
      .get() as any;

    expect(failed.status).toBe('FAILED');
    expect(failed.lastError).toMatch(/controlled Ask Studio fallback/i);
  });
});
