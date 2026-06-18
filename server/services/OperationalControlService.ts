import fs from 'fs';
import { DatabaseService } from './databaseService';
import { ExperimentAnalyticsService, ExperimentArmSummary } from './ExperimentAnalyticsService';
import { ShortsMetadataContractService } from './ShortsMetadataContractService';
import { ShortsMetadataAuditService } from './ShortsMetadataAuditService';
import { SysLogService } from './sysLogService';

export interface OperationsSnapshot {
  generatedAssets: number;
  generationRetryDue: number;
  uploadRetryDue: number;
  learningDue: number;
  learningWaiting: number;
  nextLearningDueAt: number | null;
  authRequired: number;
  qualityBlocked: number;
  metadataBlocked: number;
  metadataAuditDue: number;
  platformBusyBacklog: number;
  selectorDriftBacklog: number;
  compliantGrowthOnly: number;
  promotedArms: number;
  pausedArms: number;
  keepTestingArms: number;
  experimentArms: ExperimentArmSummary[];
  nextAction: string;
}

export interface OperationsTickResult {
  generationRetriesAlreadyManaged: number;
  generationRetriesDueForRalph: number;
  metadataAuditsApplied: number;
  uploadRetriesQueued: number;
  metadataRepairsApplied: number;
  learningPassesQueued: number;
  skippedUploadRetries: Array<{ id: string; reason: string }>;
}

export interface OperationsRiskBucket {
  category: string;
  count: number;
  nextAction: string;
  latestManifestId: string | null;
  latestError: string | null;
}

export interface OperationsTimelineStep {
  key: string;
  label: string;
  state: 'complete' | 'active' | 'failed' | 'pending';
}

export interface OperationsTimeline {
  id: string;
  title: string;
  status: string;
  processingStatus: string | null;
  experimentId: string | null;
  experimentArm: string | null;
  updatedAt: number | null;
  steps: OperationsTimelineStep[];
}

export interface OperationsDashboard {
  snapshot: OperationsSnapshot;
  riskBuckets: OperationsRiskBucket[];
  timelines: OperationsTimeline[];
}

export class OperationalControlService {
  private db = DatabaseService.getInstance();
  private experiments = new ExperimentAnalyticsService();

  public snapshot(): OperationsSnapshot {
    const experimentArms = this.experiments.summarize(12);
    const promotedArms = experimentArms.filter(arm => arm.recommendation === 'PROMOTE').length;
    const pausedArms = experimentArms.filter(arm => arm.recommendation === 'PAUSE').length;
    const keepTestingArms = experimentArms.filter(arm => arm.recommendation === 'KEEP_TESTING').length;
    const now = Date.now();

    const snapshot: OperationsSnapshot = {
      generatedAssets: this.count(`status = 'GENERATED_ASSET'`),
      generationRetryDue: this.count(`
        status = 'GENERATION_FAILED'
        AND COALESCE(retryCount, 0) < 3
        AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
        AND COALESCE(nextRetryAt, 0) <= ?
      `, now),
      uploadRetryDue: this.count(`
        status = 'UPLOAD_FAILED'
        AND COALESCE(retryCount, 0) < 3
        AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'NETWORK', 'UNKNOWN')
        AND COALESCE(nextRetryAt, 0) <= ?
      `, now),
      learningDue: this.count(`
        status = 'PUBLISHED'
        AND learningStatus = 'INSUFFICIENT_SAMPLE'
        AND COALESCE(learningDueAt, 0) <= ?
      `, now),
      learningWaiting: this.count(`
        status = 'PUBLISHED'
        AND learningStatus = 'INSUFFICIENT_SAMPLE'
        AND COALESCE(learningDueAt, 0) > ?
      `, now),
      nextLearningDueAt: this.nextLearningDueAt(now),
      authRequired: this.count(`errorCategory = 'AUTH_REQUIRED' AND status != 'PUBLISHED'`),
      qualityBlocked: this.count(`(errorCategory = 'QUALITY_GATE' OR assetQualityStatus = 'FAILED') AND status != 'PUBLISHED'`),
      metadataBlocked: this.count(`errorCategory = 'METADATA_CONTRACT' AND status != 'PUBLISHED'`),
      metadataAuditDue: this.count(`status != 'PUBLISHED' AND (COALESCE(metadataContractStatus, '') = '' OR metadataContractStatus = 'FAILED')`),
      platformBusyBacklog: this.count(`errorCategory = 'PLATFORM_BUSY' AND status != 'PUBLISHED'`),
      selectorDriftBacklog: this.count(`errorCategory = 'SELECTOR_DRIFT' AND status != 'PUBLISHED'`),
      compliantGrowthOnly: this.count(`growthComplianceStatus = 'OWNER_ONLY'`),
      promotedArms,
      pausedArms,
      keepTestingArms,
      experimentArms,
      nextAction: 'NOOP',
    };

    snapshot.nextAction = this.resolveNextAction(snapshot);
    return snapshot;
  }

  public queueDueWork(): OperationsTickResult {
    const now = Date.now();
    const skippedUploadRetries: OperationsTickResult['skippedUploadRetries'] = [];
    let uploadRetriesQueued = 0;
    let metadataRepairsApplied = 0;
    const metadataAudit = ShortsMetadataAuditService.backfill(this.db, {
      limit: 100,
      includeBlocked: false,
      now,
    });
    const metadataAuditsApplied = metadataAudit.passed + metadataAudit.repaired + metadataAudit.failed;

    const metadataRows = this.db.prepare(`
      SELECT *
      FROM manifests
      WHERE status = 'UPLOAD_FAILED'
        AND errorCategory = 'METADATA_CONTRACT'
    `).all() as any[];

    for (const row of metadataRows) {
      if (!row.localVideoPath || !fs.existsSync(row.localVideoPath)) {
        skippedUploadRetries.push({ id: row.id, reason: 'missing_local_asset_for_metadata_repair' });
        continue;
      }

      const repair = ShortsMetadataContractService.repair(row, this.db, now);
      if (!repair.validation.passed) {
        skippedUploadRetries.push({ id: row.id, reason: `metadata_repair_failed:${repair.validation.reasons.join(',')}` });
        continue;
      }

      this.db.prepare(`
        UPDATE manifests
        SET title = ?,
            description = ?,
            tags = ?,
            playlists = ?,
            alteredContent = ?,
            scheduledDate = ?,
            scheduledTime = ?,
            scheduledAtUtc = ?,
            status = 'GENERATED_ASSET',
            youtubeStatus = 'PENDING',
            processingStatus = 'QUEUED_FOR_UPLOAD_METADATA_REPAIRED',
            metadataContractStatus = 'REPAIRED',
            metadataRepairJson = ?,
            metadataRepairedAt = ?,
            lastError = NULL,
            lastUploadError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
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
      metadataRepairsApplied += 1;
    }

    const uploadRows = this.db.prepare(`
      SELECT id, localVideoPath
      FROM manifests
      WHERE status = 'UPLOAD_FAILED'
        AND COALESCE(retryCount, 0) < 3
        AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'NETWORK', 'UNKNOWN')
        AND COALESCE(nextRetryAt, 0) <= ?
    `).all(now) as Array<{ id: string; localVideoPath?: string | null }>;

    for (const row of uploadRows) {
      if (!row.localVideoPath || !fs.existsSync(row.localVideoPath)) {
        skippedUploadRetries.push({ id: row.id, reason: 'missing_local_asset' });
        continue;
      }

      this.db.prepare(`
        UPDATE manifests
        SET status = 'GENERATED_ASSET',
            youtubeStatus = 'PENDING',
            processingStatus = 'QUEUED_FOR_UPLOAD_RETRY',
            lastError = NULL,
            lastUploadError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(now, row.id);
      uploadRetriesQueued += 1;
    }

    const learningPassesQueued = this.db.prepare(`
      UPDATE manifests
      SET learningStatus = 'PENDING',
          processingStatus = 'QUEUED_FOR_DELAYED_FEEDBACK',
          learningDueAt = NULL,
          updatedAt = ?
      WHERE status = 'PUBLISHED'
        AND learningStatus = 'INSUFFICIENT_SAMPLE'
        AND COALESCE(learningDueAt, 0) <= ?
    `).run(now, now).changes;

    // Trigger engagement processing
    import('./EngagementService').then(({ EngagementService }) => {
      const engagement = new EngagementService();
      engagement.processEngagementQueue().catch((err: any) => {
          SysLogService.error(`[OperationalControl] Engagement processing failed: ${err.message}`);
      });
    });

    return {
      generationRetriesAlreadyManaged: 0,
      generationRetriesDueForRalph: this.snapshot().generationRetryDue,
      metadataAuditsApplied,
      uploadRetriesQueued,
      metadataRepairsApplied,
      learningPassesQueued,
      skippedUploadRetries,
    };
  }

  public dashboard(): OperationsDashboard {
    return {
      snapshot: this.snapshot(),
      riskBuckets: this.riskBuckets(),
      timelines: this.timelines(),
    };
  }

  private riskBuckets(): OperationsRiskBucket[] {
    const riskWhere = `
      (
        errorCategory IS NOT NULL
        OR status IN ('GENERATION_FAILED', 'UPLOAD_FAILED', 'NEEDS_REVIEW', 'FAILED')
        OR learningStatus = 'INSUFFICIENT_SAMPLE'
        OR assetQualityStatus = 'FAILED'
        OR COALESCE(metadataContractStatus, '') IN ('', 'FAILED')
      )
      AND status != 'PUBLISHED'
    `;
    const categoryExpression = `
      CASE
        WHEN errorCategory IS NOT NULL THEN errorCategory
        WHEN COALESCE(metadataContractStatus, '') IN ('', 'FAILED') THEN 'METADATA_AUDIT'
        ELSE 'UNCLASSIFIED'
      END
    `;
    const rows = this.db.prepare(`
      SELECT
        ${categoryExpression} AS category,
        COUNT(*) AS count,
        MAX(COALESCE(updatedAt, timestamp, 0)) AS latestUpdatedAt
      FROM manifests
      WHERE ${riskWhere}
      GROUP BY ${categoryExpression}
      ORDER BY count DESC, latestUpdatedAt DESC
      LIMIT 8
    `).all() as Array<{ category: string; count: number }>;

    return rows.map(row => {
      const latest = this.db.prepare(`
        SELECT id, lastError, lastUploadError, lastCommentError
        FROM manifests
        WHERE ${categoryExpression} = ?
          AND ${riskWhere}
        ORDER BY COALESCE(updatedAt, timestamp, 0) DESC
        LIMIT 1
      `).get(row.category) as { id?: string; lastError?: string | null; lastUploadError?: string | null; lastCommentError?: string | null } | undefined;

      return {
        category: row.category,
        count: row.count,
        nextAction: this.riskAction(row.category),
        latestManifestId: latest?.id || null,
        latestError: latest?.lastError || latest?.lastUploadError || latest?.lastCommentError || null,
      };
    });
  }

  private timelines(): OperationsTimeline[] {
    const rows = this.db.prepare(`
      SELECT
        id, title, status, processingStatus, youtubeStatus, commentStatus,
        ownerCommentStatus, learningStatus, experimentId, experimentArm, updatedAt, timestamp,
        localVideoPath, assetQualityStatus
      FROM manifests
      ORDER BY COALESCE(updatedAt, timestamp, 0) DESC
      LIMIT 12
    `).all() as any[];

    return rows.map(row => ({
      id: row.id,
      title: row.title || row.id,
      status: row.status || 'UNKNOWN',
      processingStatus: row.processingStatus || null,
      experimentId: row.experimentId || null,
      experimentArm: row.experimentArm || null,
      updatedAt: row.updatedAt || row.timestamp || null,
      steps: this.timelineSteps(row),
    }));
  }

  private count(whereClause: string, ...params: Array<string | number>): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS total FROM manifests WHERE ${whereClause}`).get(...params) as { total: number };
    return row.total;
  }

  private nextLearningDueAt(now: number): number | null {
    const row = this.db.prepare(`
      SELECT MIN(learningDueAt) AS nextLearningDueAt
      FROM manifests
      WHERE status = 'PUBLISHED'
        AND learningStatus = 'INSUFFICIENT_SAMPLE'
        AND COALESCE(learningDueAt, 0) > ?
    `).get(now) as { nextLearningDueAt?: number | null };

    return row.nextLearningDueAt || null;
  }

  private resolveNextAction(snapshot: OperationsSnapshot): string {
    if (snapshot.authRequired > 0) return 'MANUAL_AUTH_REVIEW';
    if (snapshot.metadataBlocked > 0) return 'REPAIR_SHORTS_METADATA_CONTRACT';
    if (snapshot.metadataAuditDue > 0) return 'AUDIT_SHORTS_METADATA_CONTRACTS';
    if (snapshot.qualityBlocked > 0) return 'REGENERATE_QUALITY_FAILURES';
    if (snapshot.uploadRetryDue > 0) return 'QUEUE_UPLOAD_RETRIES';
    if (snapshot.generationRetryDue > 0) return 'WAIT_RALPH_GENERATION_RETRY';
    if (snapshot.learningDue > 0) return 'QUEUE_DELAYED_LEARNING';
    if (snapshot.promotedArms > 0) return 'PROMOTE_WINNING_EXPERIMENT_ARMS';
    if (snapshot.keepTestingArms > 0) return 'CONTINUE_EXPERIMENT_SAMPLING';
    return 'COLLECT_MORE_REAL_SAMPLES';
  }

  private riskAction(category: string): string {
    if (category === 'AUTH_REQUIRED') return 'MANUAL_LOGIN_REVIEW';
    if (category === 'QUALITY_GATE') return 'REGENERATE_OR_INSPECT_ASSET';
    if (category === 'METADATA_CONTRACT') return 'REPAIR_TITLE_TAGS_PLAYLISTS_SCHEDULE';
    if (category === 'METADATA_AUDIT') return 'RUN_METADATA_AUDIT_BACKFILL';
    if (category === 'PLATFORM_BUSY') return 'WAIT_FOR_BACKOFF';
    if (category === 'SELECTOR_DRIFT') return 'REVIEW_BROWSER_SELECTOR_DIAGNOSTICS';
    if (category === 'NETWORK') return 'WAIT_AND_RETRY';
    return 'INSPECT_LATEST_ERROR';
  }

  private timelineSteps(row: any): OperationsTimelineStep[] {
    const status = String(row.status || '').toUpperCase();
    const youtubeStatus = String(row.youtubeStatus || '').toUpperCase();
    const commentStatus = String(row.commentStatus || row.ownerCommentStatus || '').toUpperCase();
    const learningStatus = String(row.learningStatus || '').toUpperCase();

    return [
      { key: 'plan', label: 'Plan', state: status ? 'complete' : 'pending' },
      {
        key: 'generate',
        label: 'Generate',
        state: status === 'GENERATION_FAILED'
          ? 'failed'
          : status === 'GENERATING'
            ? 'active'
            : row.localVideoPath || ['GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(status)
              ? 'complete'
              : 'pending',
      },
      {
        key: 'quality',
        label: 'Quality',
        state: row.assetQualityStatus === 'FAILED'
          ? 'failed'
          : row.localVideoPath || ['UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(status)
            ? 'complete'
            : 'pending',
      },
      {
        key: 'upload',
        label: 'Upload',
        state: status === 'UPLOAD_FAILED'
          ? 'failed'
          : status === 'UPLOADING_DOM'
            ? 'active'
            : ['SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(status)
              ? 'complete'
              : 'pending',
      },
      {
        key: 'publish',
        label: 'Publish',
        state: status === 'PUBLISHED'
          ? 'complete'
          : status === 'PUBLISH_VERIFYING' || youtubeStatus === 'VERIFYING'
            ? 'active'
            : 'pending',
      },
      {
        key: 'comment',
        label: 'Comment',
        state: commentStatus === 'FAILED'
          ? 'failed'
          : commentStatus === 'POSTING'
            ? 'active'
            : commentStatus === 'POSTED'
              ? 'complete'
              : 'pending',
      },
      {
        key: 'learn',
        label: 'Learn',
        state: learningStatus === 'FAILED'
          ? 'failed'
          : learningStatus === 'PROCESSING' || learningStatus === 'INSUFFICIENT_SAMPLE'
            ? 'active'
            : learningStatus === 'COMPLETED'
              ? 'complete'
              : 'pending',
      },
    ];
  }
}
