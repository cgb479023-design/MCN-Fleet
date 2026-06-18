import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { RalphLoopOrchestrator } from '../../server/services/RalphLoopOrchestrator';
import { startGenerationLeaseHeartbeat } from '../../server/services/VideoGenerationService';

function setupDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE manifests (
      id TEXT PRIMARY KEY,
      status TEXT,
      workflowOwner TEXT,
      processingStatus TEXT,
      youtubeStatus TEXT,
      commentStatus TEXT,
      ownerCommentStatus TEXT,
      pinnedCommentStatus TEXT,
      uploadProgress INTEGER,
      lastError TEXT,
      lastUploadError TEXT,
      errorCategory TEXT,
      nextRetryAt INTEGER,
      retryCount INTEGER,
      leaseUntil INTEGER,
      updatedAt INTEGER,
      learningStatus TEXT,
      learningDueAt INTEGER,
      lastCheckedAt INTEGER
    );
  `);
  return db;
}

describe('RalphLoop lease claiming', () => {
  it('does not claim generation when lease is active', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, leaseUntil) VALUES (?, ?, ?)').run('A', 'PLANNED', now + 60_000);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimGenerationLease(db, 'A', now)).toBe(false);
    const row = db.prepare('SELECT status FROM manifests WHERE id = ?').get('A') as any;
    expect(row.status).toBe('PLANNED');
    db.close();
  });

  it('claims generation with CAS when lease is free', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, leaseUntil, retryCount) VALUES (?, ?, ?, ?)').run('B', 'PLANNED', null, 0);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimGenerationLease(db, 'B', now)).toBe(true);
    const row = db.prepare('SELECT status, leaseUntil, processingStatus FROM manifests WHERE id = ?').get('B') as any;
    expect(row.status).toBe('GENERATING');
    expect(row.processingStatus).toBe('GENERATION_RUNNING');
    expect(row.leaseUntil).toBeGreaterThan(now);
    db.close();
  });

  it('does not claim generation when retry budget exhausted', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, retryCount, errorCategory, nextRetryAt) VALUES (?, ?, ?, ?, ?)')
      .run('C', 'GENERATION_FAILED', 3, 'UNKNOWN', now - 1);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimGenerationLease(db, 'C', now)).toBe(false);
    db.close();
  });

  it('claims upload with CAS when lease is free', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, leaseUntil) VALUES (?, ?, ?)').run('U1', 'GENERATED_ASSET', null);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimUploadLease(db, 'U1', now)).toBe(true);
    const row = db.prepare('SELECT status, youtubeStatus, processingStatus FROM manifests WHERE id = ?').get('U1') as any;
    expect(row.status).toBe('UPLOADING_DOM');
    expect(row.youtubeStatus).toBe('UPLOADING');
    expect(row.processingStatus).toBe('UPLOAD_RUNNING');
    db.close();
  });

  it('claims learning with CAS when due', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, learningStatus, leaseUntil) VALUES (?, ?, ?, ?)')
      .run('L1', 'PUBLISHED', 'PENDING', null);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimLearningLease(db, 'L1', now)).toBe(true);
    const row = db.prepare('SELECT learningStatus, leaseUntil FROM manifests WHERE id = ?').get('L1') as any;
    expect(row.learningStatus).toBe('PROCESSING');
    expect(row.leaseUntil).toBeGreaterThan(now);
    db.close();
  });

  it('does not claim learning when insufficient-sample is not due yet', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, learningStatus, learningDueAt) VALUES (?, ?, ?, ?)')
      .run('L2', 'PUBLISHED', 'INSUFFICIENT_SAMPLE', now + 60_000);
    const orchestrator: any = new RalphLoopOrchestrator();

    expect(orchestrator.claimLearningLease(db, 'L2', now)).toBe(false);
    db.close();
  });

  it('extends generation lease while job is running', () => {
    const db = setupDb();
    const now = Date.now();
    db.prepare('INSERT INTO manifests (id, status, processingStatus, workflowOwner, leaseUntil, updatedAt) VALUES (?, ?, ?, ?, ?, ?)')
      .run('H1', 'GENERATING', 'GENERATION_RUNNING', 'RALPH', now + 30_000, now);

    process.env.GENERATION_LEASE_MS = '60000';
    process.env.GENERATION_LEASE_HEARTBEAT_MS = '10000';

    const stop = startGenerationLeaseHeartbeat(db as any, 'H1');
    stop();

    const row = db.prepare('SELECT leaseUntil FROM manifests WHERE id = ?').get('H1') as any;
    expect(row.leaseUntil).toBeGreaterThan(now + 30_000);
    db.close();
  });
});
