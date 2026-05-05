import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { RalphLoopOrchestrator } from '../../server/services/RalphLoopOrchestrator';

describe('RalphLoop scheduled publish gate', () => {
  it('treats past scheduledAtUtc rows as due', () => {
    const orchestrator = new RalphLoopOrchestrator() as any;
    expect(orchestrator.isScheduledPublishDue({
      scheduledAtUtc: new Date(Date.now() - 60_000).toISOString()
    })).toBe(true);
  });

  it('does not verify future scheduled rows early', () => {
    const orchestrator = new RalphLoopOrchestrator() as any;
    expect(orchestrator.isScheduledPublishDue({
      scheduledAtUtc: new Date(Date.now() + 60_000).toISOString()
    })).toBe(false);
  });

  it('allows verification when no parseable schedule remains', () => {
    const orchestrator = new RalphLoopOrchestrator() as any;
    expect(orchestrator.isScheduledPublishDue({ scheduledAtUtc: 'not-a-date' })).toBe(true);
  });

  it('detects duplicate assets already active in the publish pipeline', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE manifests (
        id TEXT PRIMARY KEY,
        assetHash TEXT,
        youtubeUrl TEXT,
        status TEXT,
        updatedAt INTEGER
      );
    `);
    db.prepare('INSERT INTO manifests (id, assetHash, youtubeUrl, status, updatedAt) VALUES (?, ?, ?, ?, ?)')
      .run('ACTIVE_DUPLICATE', 'sha-123', 'https://youtu.be/active123', 'SCHEDULED', 2);
    db.prepare('INSERT INTO manifests (id, assetHash, youtubeUrl, status, updatedAt) VALUES (?, ?, ?, ?, ?)')
      .run('FAILED_DUPLICATE', 'sha-123', null, 'UPLOAD_FAILED', 3);

    const orchestrator = new RalphLoopOrchestrator() as any;
    const duplicate = orchestrator.findActiveDuplicateAsset(db, 'CURRENT', 'sha-123');

    expect(duplicate).toMatchObject({
      id: 'ACTIVE_DUPLICATE',
      youtubeUrl: 'https://youtu.be/active123',
      status: 'SCHEDULED'
    });
    expect(orchestrator.findActiveDuplicateAsset(db, 'CURRENT', 'sha-missing')).toBeNull();
    db.close();
  });

  it('marks secondary comments skipped even when requested', () => {
    const previous = process.env.ALLOW_SECONDARY_COMMENT_SWARM;
    process.env.ALLOW_SECONDARY_COMMENT_SWARM = 'true';
    const orchestrator = new RalphLoopOrchestrator() as any;
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE manifests (
        id TEXT PRIMARY KEY,
        ghostCommentStatus TEXT,
        growthComplianceStatus TEXT,
        growthComplianceNotes TEXT,
        updatedAt INTEGER
      );
    `);
    db.prepare('INSERT INTO manifests (id, ghostCommentStatus) VALUES (?, ?)').run('COMMENT_REQUESTED', 'REQUESTED');

    orchestrator.markSecondaryCommentsSkipped(db, 'COMMENT_REQUESTED');

    const row = db.prepare('SELECT ghostCommentStatus, growthComplianceStatus, growthComplianceNotes FROM manifests WHERE id = ?')
      .get('COMMENT_REQUESTED') as any;
    expect(row).toMatchObject({
      ghostCommentStatus: 'SKIPPED',
      growthComplianceStatus: 'OWNER_ONLY',
      growthComplianceNotes: 'Secondary comment swarm disabled by compliance policy.'
    });

    if (previous === undefined) {
      delete process.env.ALLOW_SECONDARY_COMMENT_SWARM;
    } else {
      process.env.ALLOW_SECONDARY_COMMENT_SWARM = previous;
    }
    db.close();
  });
});
