import { ShortsMetadataContractService } from './ShortsMetadataContractService';

export interface ShortsMetadataAuditOptions {
  limit?: number;
  dryRun?: boolean;
  includeBlocked?: boolean;
  now?: number;
}

export interface ShortsMetadataAuditResult {
  scanned: number;
  passed: number;
  repaired: number;
  failed: number;
  failedIds: string[];
  dryRun: boolean;
}

export class ShortsMetadataAuditService {
  public static backfill(db: any, options: ShortsMetadataAuditOptions = {}): ShortsMetadataAuditResult {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(options.limit || 100)));
    const dryRun = options.dryRun === true;
    const includeBlocked = options.includeBlocked !== false;
    const now = options.now || Date.now();
    const blockedClause = includeBlocked ? "OR errorCategory = 'METADATA_CONTRACT'" : '';
    const rows = db.prepare(`
      SELECT *
      FROM manifests
      WHERE status != 'PUBLISHED'
        AND (
          COALESCE(metadataContractStatus, '') = ''
          OR metadataContractStatus = 'FAILED'
          ${blockedClause}
        )
      ORDER BY COALESCE(updatedAt, timestamp, 0) DESC
      LIMIT ?
    `).all(safeLimit) as any[];

    const result: ShortsMetadataAuditResult = {
      scanned: rows.length,
      passed: 0,
      repaired: 0,
      failed: 0,
      failedIds: [],
      dryRun,
    };

    for (const row of rows) {
      const current = ShortsMetadataContractService.validate(row, now);
      if (current.passed) {
        result.passed += 1;
        if (dryRun) continue;
        db.prepare(`
          UPDATE manifests
          SET metadataContractStatus = 'PASSED',
              metadataRepairJson = ?,
              metadataRepairedAt = NULL,
              updatedAt = ?
          WHERE id = ?
        `).run(JSON.stringify({ validation: current }), now, row.id);
        continue;
      }

      const repair = ShortsMetadataContractService.repair(row, db, now);
      if (!repair.validation.passed) {
        result.failed += 1;
        result.failedIds.push(row.id);
        if (dryRun) continue;
        db.prepare(`
          UPDATE manifests
          SET metadataContractStatus = 'FAILED',
              metadataRepairJson = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(JSON.stringify({ validation: repair.validation }), now, row.id);
        continue;
      }

      result.repaired += 1;
      if (dryRun) continue;
      db.prepare(`
        UPDATE manifests
        SET title = ?,
            description = ?,
            tags = ?,
            playlists = ?,
            alteredContent = ?,
            scheduledDate = ?,
            scheduledTime = ?,
            scheduledAtUtc = ?,
            metadataContractStatus = 'REPAIRED',
            metadataRepairJson = ?,
            metadataRepairedAt = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(
        repair.repaired.title,
        repair.repaired.description,
        repair.repaired.tags,
        repair.repaired.playlists,
        repair.repaired.alteredContent,
        repair.repaired.scheduledDate,
        repair.repaired.scheduledTime,
        repair.repaired.scheduledAtUtc,
        JSON.stringify({
          changedFields: repair.changedFields,
          validation: repair.validation,
        }),
        now,
        now,
        row.id
      );
    }

    return result;
  }
}
