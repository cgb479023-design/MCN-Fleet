import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

function openWritableDb(): Database.Database {
  const candidates = [
    path.join(process.cwd(), 'platform.db'),
    path.join(process.cwd(), '.playwright-fleet', 'platform.db')
  ];

  for (const dbPath of candidates) {
    if (!fs.existsSync(dbPath)) continue;
    const db = new Database(dbPath);
    try {
      const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manifests'").get() as { name?: string } | undefined;
      if (row?.name === 'manifests') return db;
    } catch {
      // try next candidate
    }
    db.close();
  }

  throw new Error(`No writable manifests table found in databases: ${candidates.join(', ')}`);
}

const db = openWritableDb();
try {
  const rows = db.prepare(`
    SELECT id, status, processingStatus
    FROM manifests
    WHERE status IN ('GENERATING', 'PROCESSING', 'GENERATED', 'GENERATED_ASSET', 'UPLOADING', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
      OR processingStatus LIKE '%RETRY_SCHEDULED'
      OR (
        status = 'GENERATION_FAILED'
        AND COALESCE(retryCount, 0) < 3
        AND COALESCE(nextRetryAt, 0) > 0
        AND COALESCE(errorCategory, '') IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
      )
  `).all() as Array<{ id: string; status: string; processingStatus?: string | null }>;

  if (!rows.length) {
    console.log('[E2E-CLEAR] no stale active manifests.');
    process.exit(0);
  }

  const stmt = db.prepare(`
    UPDATE manifests
    SET
      status = 'UPLOAD_FAILED',
      youtubeStatus = 'FAILED',
      processingStatus = 'E2E_PREFLIGHT_CLEARED_STALE_ACTIVE_QUEUE',
      commentStatus = 'FAILED',
      pinnedCommentStatus = 'FAILED',
      ghostCommentStatus = 'FAILED',
      errorCategory = COALESCE(errorCategory, 'UNKNOWN'),
      leaseUntil = NULL,
      nextRetryAt = NULL,
      lastUploadError = COALESCE(lastUploadError, 'E2E preflight cleared stale active manifest queue.'),
      lastCommentError = COALESCE(lastCommentError, 'E2E preflight cleared stale active manifest queue.'),
      updatedAt = ?
    WHERE id = ?
  `);

  const tx = db.transaction((manifestRows: typeof rows) => {
    for (const row of manifestRows) stmt.run(Date.now(), row.id);
  });
  tx(rows);

  console.log(`[E2E-CLEAR] cleared ${rows.length} stale active manifests: ${rows.map((row) => `${row.id}:${row.status}`).join(', ')}`);
} finally {
  db.close();
}
