import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { registerPublishPlanRoutes } from '../../server/services/registerPublishPlanRoutes';
import { DatabaseService } from '../../server/services/databaseService';
import { VideoAssetQualityService } from '../../server/services/VideoAssetQualityService';

describe('Publish plan routes', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_publish_plan_routes.db');
  const assetPath = path.join(process.cwd(), '.runtime', 'test_publish_asset.mp4');
  const previousStrictProbe = process.env.REQUIRE_STRICT_VIDEO_PROBE;
  let request: ReturnType<typeof supertest>;

  beforeEach(() => {
    process.env.REQUIRE_STRICT_VIDEO_PROBE = 'false';

    const existing = (DatabaseService as any).instance;
    if (existing && typeof existing.close === 'function') {
      try { existing.close(); } catch { /* best-effort cleanup */ }
    }

    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(testDbPath)) {
      try { fs.unlinkSync(testDbPath); } catch { /* Windows can retain short-lived WAL locks. */ }
    }
    fs.writeFileSync(assetPath, Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypisom'),
      Buffer.alloc(150_000),
    ]));

    const db = new Database(testDbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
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
        scheduledAtUtc TEXT,
        commentStatus TEXT,
        ownerCommentStatus TEXT,
        pinnedCommentStatus TEXT,
        ghostCommentStatus TEXT,
        preferredPlatform TEXT,
        youtubeStatus TEXT,
        processingStatus TEXT,
        uploadProgress INTEGER DEFAULT 0,
        workflowOwner TEXT,
        timestamp INTEGER,
        videoPrompt TEXT,
        localVideoPath TEXT,
        youtubeVideoId TEXT,
        youtubeUrl TEXT,
        publishedAt INTEGER,
        retryCount INTEGER DEFAULT 0,
        lastError TEXT,
        lastUploadError TEXT,
        lastCommentError TEXT,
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

    db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, status, preferredPlatform,
        youtubeStatus, processingStatus, workflowOwner, timestamp, videoPrompt,
        localVideoPath, youtubeUrl, youtubeVideoId, commentStatus, ownerCommentStatus,
        pinnedCommentStatus, ghostCommentStatus, sourceGeneId, genomeSignature, learningStatus,
        assetQualityStatus, growthComplianceStatus, experimentId, experimentArm
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'PLAN_ROUTE',
      'KAREN_AI',
      'Route Plan',
      'Description',
      'Pinned',
      'GENERATED_ASSET',
      'geminigen',
      'PENDING',
      'ASSET_READY',
      'E2E',
      Date.now(),
      'Prompt',
      assetPath,
      'https://youtu.be/route123',
      'route123',
      'PENDING',
      'PENDING',
      'PENDING',
      'NOT_REQUESTED',
      'GENE_ROUTE',
      '{"hookWindowSeconds":0.8}',
      'PENDING',
      'PASSED',
      'OWNER_ONLY',
      'EXP_ROUTE',
      'GENE_ROUTE'
    );

    db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, status, preferredPlatform,
        youtubeStatus, processingStatus, workflowOwner, timestamp, videoPrompt,
        localVideoPath, youtubeUrl, youtubeVideoId, commentStatus, ownerCommentStatus,
        pinnedCommentStatus, ghostCommentStatus, sourceGeneId, genomeSignature, learningStatus,
        learningDueAt, assetQualityStatus, growthComplianceStatus, experimentId, experimentArm
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'PLAN_LEARNING_WAITING',
      'KAREN_AI',
      'Learning Waiting Plan',
      'Description',
      'Pinned',
      'PUBLISHED',
      'geminigen',
      'PUBLISHED',
      'PUBLISHED',
      'RALPH',
      Date.now() - 3,
      'Prompt',
      assetPath,
      'https://youtu.be/wait123',
      'wait123',
      'POSTED',
      'POSTED',
      'POSTED',
      'SKIPPED',
      'GENE_ROUTE',
      '{"hookWindowSeconds":0.8}',
      'INSUFFICIENT_SAMPLE',
      Date.now() + 60 * 60 * 1000,
      'PASSED',
      'OWNER_ONLY',
      'EXP_ROUTE',
      'GENE_ROUTE'
    );

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('GENE_ROUTE', 'KAREN_AI', 'active', '[]', 0.8, 0.7, 2.5, 0.72, 0.6, 120, 0.9, Date.now(), Date.now());

    db.prepare(`
      INSERT INTO retention_snapshots (
        id, channelId, videoUrl, retentionRate, avdPercent, first3sHold, completionRate,
        engagementVelocity, likeRate, commentRate, trendAlignment, genomeSignature,
        viewCount, likeCount, commentCount, telemetrySource, firstHourVelocity,
        shortsFeedShare, rewatchRatio, studioMetricConfidence, rawTelemetryJson, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'RET_PLAN_ROUTE',
      'KAREN_AI',
      'https://youtu.be/route123',
      0.74,
      83,
      0.9,
      0.69,
      0.5,
      0.05,
      0.01,
      0.8,
      '{"hookWindowSeconds":0.8}',
      1200,
      60,
      12,
      'STUDIO_ASK_AI',
      1450,
      0.92,
      1.08,
      0.84,
      '{"source":"STUDIO_ASK_AI"}',
      Date.now()
    );

    db.prepare(`
      UPDATE manifests
      SET title = ?,
          description = ?,
          tags = ?,
          playlists = ?,
          alteredContent = 'YES',
          scheduledDate = '2026-04-29',
          scheduledTime = '20:30',
          scheduledAtUtc = '2099-04-30T00:30:00.000Z'
      WHERE id = 'PLAN_ROUTE'
    `).run(
      'Wait for it... AI checkout snaps back 😱',
      [
        'A rude shopper slaps an unbranded self-checkout and gets splashed.',
        "Subscribe or you're next 🤖🎯",
        '#KarenvsAI #instantkarma #cctvfootage',
        'AI-generated satire comedy. Altered/synthetic content.'
      ].join('\n\n'),
      JSON.stringify(['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice', 'self checkout']),
      JSON.stringify(['Karen vs AI Shorts', 'Instant Karma Fails'])
    );

    db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, status, preferredPlatform,
        youtubeStatus, processingStatus, workflowOwner, timestamp, videoPrompt,
        localVideoPath, youtubeUrl, youtubeVideoId, commentStatus, ownerCommentStatus,
        pinnedCommentStatus, ghostCommentStatus, sourceGeneId, genomeSignature, learningStatus,
        assetQualityStatus, growthComplianceStatus, experimentId, experimentArm,
        errorCategory, nextRetryAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'PLAN_UPLOAD_RETRY',
      'KAREN_AI',
      'Upload Retry Plan',
      'Description',
      'Pinned',
      'UPLOAD_FAILED',
      'geminigen',
      'FAILED',
      'UPLOAD_RETRY_SCHEDULED',
      'RALPH',
      Date.now() - 1,
      'Prompt',
      assetPath,
      null,
      null,
      'PENDING',
      'PENDING',
      'PENDING',
      'NOT_REQUESTED',
      'GENE_ROUTE',
      '{"hookWindowSeconds":0.8}',
      'PENDING',
      'PASSED',
      'OWNER_ONLY',
      'EXP_ROUTE',
      'GENE_ROUTE',
      'NETWORK',
      Date.now() - 1000
    );

    db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, status, preferredPlatform,
        youtubeStatus, processingStatus, workflowOwner, timestamp, videoPrompt,
        localVideoPath, youtubeUrl, youtubeVideoId, commentStatus, ownerCommentStatus,
        pinnedCommentStatus, ghostCommentStatus, sourceGeneId, genomeSignature, learningStatus,
        learningDueAt, assetQualityStatus, growthComplianceStatus, experimentId, experimentArm
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'PLAN_LEARNING_DUE',
      'KAREN_AI',
      'Learning Due Plan',
      'Description',
      'Pinned',
      'PUBLISHED',
      'geminigen',
      'PUBLISHED',
      'PUBLISHED',
      'RALPH',
      Date.now() - 2,
      'Prompt',
      assetPath,
      'https://youtu.be/learn123',
      'learn123',
      'POSTED',
      'POSTED',
      'POSTED',
      'SKIPPED',
      'GENE_ROUTE',
      '{"hookWindowSeconds":0.8}',
      'INSUFFICIENT_SAMPLE',
      Date.now() - 1000,
      'PASSED',
      'OWNER_ONLY',
      'EXP_ROUTE',
      'GENE_ROUTE'
    );

    (DatabaseService as any).instance = db;

    const app = express();
    app.use(express.json());
    registerPublishPlanRoutes(app, {
      generateLethalContent: async () => ({
        content: {
          title: 'Self-checkout refuses service',
          description: 'A rude shopper slaps an unbranded self-checkout and gets splashed.',
          pinnedComment: 'What would you do?',
          preferredPlatform: 'geminigen',
          videoPrompt: 'CCTV footage, generic adult shopper, unbranded self-checkout, vertical short.',
          tags: ['self checkout', 'robot fail'],
          playlists: ['Extra Playlist']
        }
      })
    } as any);
    request = supertest(app);
  });

  afterAll(() => {
    const db = (DatabaseService as any).instance;
    if (db && typeof db.close === 'function') {
      try { db.close(); } catch { /* best-effort cleanup */ }
    }
    try { (DatabaseService as any).instance = undefined; } catch { /* best-effort cleanup */ }
    try { fs.unlinkSync(assetPath); } catch { /* best-effort cleanup */ }
    if (previousStrictProbe === undefined) {
      delete process.env.REQUIRE_STRICT_VIDEO_PROBE;
    } else {
      process.env.REQUIRE_STRICT_VIDEO_PROBE = previousStrictProbe;
    }
  });

  it('returns closed-loop fields for PublishPlan GUI', async () => {
    const res = await request.get('/api/ypp/plan');

    expect(res.status).toBe(200);
    const routeRow = res.body.data.find((row: any) => row.id === 'PLAN_ROUTE');
    expect(routeRow).toBeTruthy();
    expect(routeRow).toMatchObject({
      id: 'PLAN_ROUTE',
      assetBytes: 150012,
      sourceGeneId: 'GENE_ROUTE',
      learningStatus: 'PENDING',
      geneFitnessStatus: 'active',
      assetQualityStatus: 'PASSED',
      growthComplianceStatus: 'OWNER_ONLY',
      experimentId: 'EXP_ROUTE',
      experimentArm: 'GENE_ROUTE',
    });
    expect(routeRow.feedbackTelemetry).toMatchObject({
      telemetrySource: 'STUDIO_ASK_AI',
      firstHourVelocity: 1450,
      shortsFeedShare: 0.92,
      rewatchRatio: 1.08,
      studioMetricConfidence: 0.84,
      retentionRate: 0.74,
    });
  });

  it('creates Shorts plans with required metadata defaults', async () => {
    const res = await request.post('/api/ypp/generate').send({ forceScheduleInMinutes: 30 });

    expect(res.status).toBe(200);
    expect(res.body.data.content).toMatchObject({
      preferredPlatform: 'geminigen',
      alteredContent: 'YES',
      tags: expect.arrayContaining(['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice', 'self checkout']),
      playlists: expect.arrayContaining(['Karen vs AI Shorts', 'Instant Karma Fails', 'Extra Playlist']),
    });
    expect(res.body.data.content.title.length).toBeLessThan(80);
    expect(res.body.data.content.description).toContain("Subscribe or you're next");
    expect(res.body.data.content.description).toContain('AI-generated satire comedy');
    expect(res.body.data.content.scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.data.content.scheduledTime).toMatch(/^\d{2}:\d{2}$/);

    const row = (DatabaseService as any).instance
      .prepare('SELECT tags, playlists, alteredContent, scheduledAtUtc, metadataContractStatus, metadataRepairJson, metadataRepairedAt FROM manifests WHERE id = ?')
      .get(res.body.data.plan_id);
    expect(JSON.parse(row.tags)).toEqual(expect.arrayContaining(['Karen vs AI', 'self checkout']));
    expect(JSON.parse(row.playlists)).toEqual(expect.arrayContaining(['Karen vs AI Shorts', 'Instant Karma Fails']));
    expect(row.alteredContent).toBe('YES');
    expect(Date.parse(row.scheduledAtUtc)).toEqual(expect.any(Number));
    expect(row.metadataContractStatus).toBe('PASSED');
    expect(JSON.parse(row.metadataRepairJson).validation.passed).toBe(true);
    expect(row.metadataRepairedAt).toBeNull();
  });

  it('returns experiment arm statistics', async () => {
    const res = await request.get('/api/ypp/experiments');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      experimentId: 'EXP_ROUTE',
      experimentArm: 'GENE_ROUTE',
      total: 4,
      recommendation: expect.any(String),
    });
  });

  it('returns operations snapshot and queues due work', async () => {
    const snapshot = await request.get('/api/ypp/operations');

    expect(snapshot.status).toBe(200);
    expect(snapshot.body.data).toMatchObject({
      uploadRetryDue: 1,
      learningDue: 1,
      learningWaiting: 1,
      nextLearningDueAt: expect.any(Number),
      metadataAuditDue: expect.any(Number),
      nextAction: expect.any(String),
    });

    const tick = await request.post('/api/ypp/operations/tick').send({});
    expect(tick.status).toBe(200);
    expect(tick.body.data).toMatchObject({
      metadataAuditsApplied: expect.any(Number),
      uploadRetriesQueued: 1,
      learningPassesQueued: 1,
    });

    const uploadRetry = (DatabaseService as any).instance
      .prepare('SELECT status, processingStatus FROM manifests WHERE id = ?')
      .get('PLAN_UPLOAD_RETRY');
    const learningRetry = (DatabaseService as any).instance
      .prepare('SELECT learningStatus, processingStatus FROM manifests WHERE id = ?')
      .get('PLAN_LEARNING_DUE');

    expect(uploadRetry).toMatchObject({ status: 'GENERATED_ASSET', processingStatus: 'QUEUED_FOR_UPLOAD_RETRY' });
    expect(learningRetry).toMatchObject({ learningStatus: 'PENDING', processingStatus: 'QUEUED_FOR_DELAYED_FEEDBACK' });
  });

  it('audits legacy metadata rows during operations tick without publishing', async () => {
    (DatabaseService as any).instance
      .prepare(`
        UPDATE manifests
        SET title = 'Plain title',
            description = 'No CTA',
            tags = 'self checkout',
            playlists = '',
            alteredContent = 'NO',
            scheduledDate = NULL,
            scheduledTime = NULL,
            scheduledAtUtc = NULL,
            metadataContractStatus = NULL,
            metadataRepairJson = NULL,
            metadataRepairedAt = NULL,
            status = 'GENERATED_ASSET',
            youtubeStatus = 'PENDING',
            errorCategory = NULL
        WHERE id = ?
      `)
      .run('PLAN_ROUTE');

    const snapshot = await request.get('/api/ypp/operations');
    expect(snapshot.body.data.metadataAuditDue).toBeGreaterThan(0);

    const tick = await request.post('/api/ypp/operations/tick').send({});
    expect(tick.status).toBe(200);
    expect(tick.body.data.metadataAuditsApplied).toBeGreaterThan(0);

    const row = (DatabaseService as any).instance
      .prepare('SELECT status, youtubeStatus, errorCategory, metadataContractStatus, metadataRepairJson, metadataRepairedAt FROM manifests WHERE id = ?')
      .get('PLAN_ROUTE');
    expect(row).toMatchObject({
      status: 'GENERATED_ASSET',
      youtubeStatus: 'PENDING',
      errorCategory: null,
      metadataContractStatus: 'REPAIRED',
    });
    expect(JSON.parse(row.metadataRepairJson).validation.passed).toBe(true);
    expect(row.metadataRepairedAt).toEqual(expect.any(Number));
  });

  it('backfills legacy metadata audit state without publishing', async () => {
    (DatabaseService as any).instance
      .prepare(`
        UPDATE manifests
        SET title = 'Plain title',
            description = 'No CTA',
            tags = 'self checkout',
            playlists = '',
            alteredContent = 'NO',
            scheduledDate = NULL,
            scheduledTime = NULL,
            scheduledAtUtc = NULL,
            metadataContractStatus = NULL,
            metadataRepairJson = NULL,
            metadataRepairedAt = NULL
        WHERE id = ?
      `)
      .run('PLAN_UPLOAD_RETRY');

    const res = await request.post('/api/ypp/metadata/backfill').send({ limit: 20 });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      scanned: expect.any(Number),
      repaired: expect.any(Number),
      failed: 0,
    });
    const row = (DatabaseService as any).instance
      .prepare('SELECT status, youtubeStatus, metadataContractStatus, metadataRepairJson, metadataRepairedAt, tags, playlists, alteredContent, scheduledAtUtc FROM manifests WHERE id = ?')
      .get('PLAN_UPLOAD_RETRY');
    expect(row).toMatchObject({
      status: 'UPLOAD_FAILED',
      youtubeStatus: 'FAILED',
      metadataContractStatus: 'REPAIRED',
      alteredContent: 'YES',
    });
    expect(JSON.parse(row.metadataRepairJson).validation.passed).toBe(true);
    expect(row.metadataRepairedAt).toEqual(expect.any(Number));
    expect(JSON.parse(row.tags)).toEqual(expect.arrayContaining(['Karen vs AI', 'self checkout']));
    expect(JSON.parse(row.playlists)).toEqual(['Karen vs AI Shorts', 'Instant Karma Fails']);
    expect(Date.parse(row.scheduledAtUtc)).toEqual(expect.any(Number));
  });

  it('returns operations dashboard risk and timeline data', async () => {
    const res = await request.get('/api/ypp/operations/dashboard');

    expect(res.status).toBe(200);
    expect(res.body.data.snapshot).toMatchObject({
      nextAction: expect.any(String),
      metadataAuditDue: expect.any(Number),
      learningWaiting: 1,
      nextLearningDueAt: expect.any(Number),
    });
    expect(res.body.data.riskBuckets).toEqual(expect.any(Array));
    expect(res.body.data.timelines[0]).toMatchObject({
      id: expect.any(String),
      steps: expect.arrayContaining([
        expect.objectContaining({ key: 'plan' }),
        expect.objectContaining({ key: 'learn' }),
      ]),
    });
  });

  it('queues a generated asset for publish', async () => {
    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/publish').send({});

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ action: 'queued_publish', status: 'GENERATED_ASSET' });
    const row = (DatabaseService as any).instance.prepare('SELECT status, workflowOwner, processingStatus, metadataContractStatus, metadataRepairJson FROM manifests WHERE id = ?').get('PLAN_ROUTE');
    expect(row).toMatchObject({ status: 'GENERATED_ASSET', workflowOwner: 'RALPH', processingStatus: 'QUEUED_FOR_UPLOAD', metadataContractStatus: 'PASSED' });
    expect(JSON.parse(row.metadataRepairJson).validation.passed).toBe(true);
  });

  it('repairs incomplete Shorts metadata during publish queueing', async () => {
    (DatabaseService as any).instance
      .prepare("UPDATE manifests SET playlists = ? WHERE id = ?")
      .run(JSON.stringify(['Karen vs AI Shorts']), 'PLAN_ROUTE');

    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/publish').send({});

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ action: 'queued_publish', status: 'GENERATED_ASSET' });
    const row = (DatabaseService as any).instance
      .prepare('SELECT status, youtubeStatus, processingStatus, errorCategory, playlists, metadataContractStatus, metadataRepairJson, metadataRepairedAt FROM manifests WHERE id = ?')
      .get('PLAN_ROUTE');
    expect(row).toMatchObject({
      status: 'GENERATED_ASSET',
      youtubeStatus: 'PENDING',
      processingStatus: 'QUEUED_FOR_UPLOAD',
      errorCategory: null
    });
    expect(JSON.parse(row.playlists)).toEqual(['Karen vs AI Shorts', 'Instant Karma Fails']);
    expect(row.metadataContractStatus).toBe('REPAIRED');
    expect(JSON.parse(row.metadataRepairJson).changedFields).toContain('playlists');
    expect(row.metadataRepairedAt).toEqual(expect.any(Number));
  });

  it('rejects publish queueing when the same asset hash is already active', async () => {
    const quality = VideoAssetQualityService.inspect(assetPath, { probe: false });
    (DatabaseService as any).instance
      .prepare(`
        INSERT INTO manifests (id, assetHash, youtubeUrl, status, updatedAt)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run('PLAN_DUPLICATE_ACTIVE', quality.sha256, 'https://youtu.be/duplicate123', 'STUDIO_PROCESSING', Date.now());

    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/publish').send({});

    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Duplicate generated asset');
    const row = (DatabaseService as any).instance
      .prepare('SELECT status, assetQualityStatus, errorCategory, lastError FROM manifests WHERE id = ?')
      .get('PLAN_ROUTE');
    expect(row).toMatchObject({
      assetQualityStatus: 'FAILED',
      errorCategory: 'QUALITY_GATE',
    });
    expect(row.lastError).toContain('PLAN_DUPLICATE_ACTIVE');
  });

  it('repairs incomplete Shorts metadata and requeues upload-ready assets', async () => {
    (DatabaseService as any).instance
      .prepare(`
        UPDATE manifests
        SET title = 'Plain title',
            description = 'No CTA',
            tags = 'self checkout',
            playlists = '',
            alteredContent = 'NO',
            scheduledDate = NULL,
            scheduledTime = NULL,
            scheduledAtUtc = NULL,
            status = 'UPLOAD_FAILED',
            youtubeStatus = 'FAILED',
            errorCategory = 'METADATA_CONTRACT',
            processingStatus = 'METADATA_CONTRACT_FAILED'
        WHERE id = ?
      `)
      .run('PLAN_ROUTE');

    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/repair-metadata').send({});

    expect(res.status).toBe(200);
    expect(res.body.data.validation.passed).toBe(true);
    const row = (DatabaseService as any).instance
      .prepare('SELECT title, description, tags, playlists, alteredContent, scheduledAtUtc, status, youtubeStatus, processingStatus, errorCategory, metadataContractStatus, metadataRepairJson, metadataRepairedAt FROM manifests WHERE id = ?')
      .get('PLAN_ROUTE');
    expect(row).toMatchObject({
      alteredContent: 'YES',
      status: 'GENERATED_ASSET',
      youtubeStatus: 'PENDING',
      processingStatus: 'QUEUED_FOR_UPLOAD_METADATA_REPAIRED',
      errorCategory: null
    });
    expect(row.metadataContractStatus).toBe('REPAIRED');
    expect(JSON.parse(row.metadataRepairJson).changedFields).toEqual(expect.arrayContaining(['title', 'description', 'tags', 'playlists', 'alteredContent', 'scheduledAtUtc']));
    expect(row.metadataRepairedAt).toEqual(expect.any(Number));
    expect(row.title).toMatch(/Wait for it/i);
    expect(row.description).toContain("Subscribe or you're next");
    expect(JSON.parse(row.tags)).toEqual(expect.arrayContaining(['Karen vs AI', 'self checkout']));
    expect(JSON.parse(row.playlists)).toEqual(['Karen vs AI Shorts', 'Instant Karma Fails']);
    expect(Date.parse(row.scheduledAtUtc)).toEqual(expect.any(Number));
  });

  it('repairs metadata contract failures during operations tick', async () => {
    (DatabaseService as any).instance
      .prepare(`
        UPDATE manifests
        SET title = 'Plain title',
            description = 'No CTA',
            tags = 'self checkout',
            playlists = '',
            alteredContent = 'NO',
            scheduledDate = NULL,
            scheduledTime = NULL,
            scheduledAtUtc = NULL,
            status = 'UPLOAD_FAILED',
            youtubeStatus = 'FAILED',
            errorCategory = 'METADATA_CONTRACT',
            processingStatus = 'METADATA_CONTRACT_FAILED'
        WHERE id = ?
      `)
      .run('PLAN_ROUTE');

    const snapshot = await request.get('/api/ypp/operations');
    expect(snapshot.body.data).toMatchObject({
      metadataBlocked: 1,
      nextAction: 'REPAIR_SHORTS_METADATA_CONTRACT'
    });

    const tick = await request.post('/api/ypp/operations/tick').send({});
    expect(tick.status).toBe(200);
    expect(tick.body.data).toMatchObject({
      metadataRepairsApplied: 1
    });

    const row = (DatabaseService as any).instance
      .prepare('SELECT status, youtubeStatus, processingStatus, errorCategory, metadataContractStatus, metadataRepairJson, metadataRepairedAt FROM manifests WHERE id = ?')
      .get('PLAN_ROUTE');
    expect(row).toMatchObject({
      status: 'GENERATED_ASSET',
      youtubeStatus: 'PENDING',
      processingStatus: 'QUEUED_FOR_UPLOAD_METADATA_REPAIRED',
      errorCategory: null
    });
    expect(row.metadataContractStatus).toBe('REPAIRED');
    expect(JSON.parse(row.metadataRepairJson).validation.passed).toBe(true);
    expect(row.metadataRepairedAt).toEqual(expect.any(Number));
  });

  it('queues published manifest feedback', async () => {
    (DatabaseService as any).instance
      .prepare("UPDATE manifests SET status = 'PUBLISHED', youtubeStatus = 'PUBLISHED' WHERE id = ?")
      .run('PLAN_ROUTE');

    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/feedback').send({});

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ action: 'queued_feedback', status: 'PUBLISHED' });
    const row = (DatabaseService as any).instance.prepare('SELECT status, learningStatus, processingStatus FROM manifests WHERE id = ?').get('PLAN_ROUTE');
    expect(row).toMatchObject({ status: 'PUBLISHED', learningStatus: 'PENDING', processingStatus: 'QUEUED_FOR_FEEDBACK' });
  });

  it('rejects feedback for unverified published URLs', async () => {
    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/feedback').send({});

    expect(res.status).toBe(409);
    expect(res.body.message).toContain('publicly verified');
  });

  it('queues failed plan generation through RalphLoop', async () => {
    (DatabaseService as any).instance.prepare("UPDATE manifests SET status = 'GENERATION_FAILED', localVideoPath = NULL WHERE id = ?").run('PLAN_ROUTE');
    const res = await request.post('/api/ypp/plan/PLAN_ROUTE/generate').send({});

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ action: 'queued_generation', status: 'PLANNED' });
    const row = (DatabaseService as any).instance.prepare('SELECT status, workflowOwner, processingStatus FROM manifests WHERE id = ?').get('PLAN_ROUTE');
    expect(row).toMatchObject({ status: 'PLANNED', workflowOwner: 'RALPH', processingStatus: 'QUEUED_FOR_GENERATION' });
  });
});
