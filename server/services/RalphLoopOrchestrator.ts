import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { VideoGenerationService } from './VideoGenerationService';
import { MatrixUploader } from '../matrix/MatrixUploader';
import { AutoCommentService } from './AutoCommentService';
import { ManifestLearningService } from './ManifestLearningService';
import { ErrorSelfHealingService } from './ErrorSelfHealingService';
import { VideoAssetQualityService } from './VideoAssetQualityService';
import { OperationalControlService } from './OperationalControlService';
import { ShortsMetadataContractService } from './ShortsMetadataContractService';
import { chromium } from 'playwright';
import { UniverseScheduler } from './UniverseScheduler';

const GENERATION_LEASE_MS = envNumber('GENERATION_LEASE_MS', 60 * 60 * 1000);
const UPLOAD_LEASE_MS = 90 * 60 * 1000;
const LEARNING_LEASE_MS = 20 * 60 * 1000;

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export class RalphLoopOrchestrator {
  private static readonly generationPlatformsInFlight = new Set<string>();
  private isRunning = false;
  private interval: NodeJS.Timeout | null = null;

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    SysLogService.info('[RalphLoop] Orchestrator online. Monitoring publish queue...');
    this.interval = setInterval(() => void this.tick(), 15000);
    void this.tick();
  }

  public stop() {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    SysLogService.info('[RalphLoop] Orchestrator halted.');
  }

  private async tick() {
    try {
      const db = DatabaseService.getInstance();
      const manifestPrefix = typeof process.env.E2E_ONLY_MANIFEST_PREFIX === 'string' && process.env.E2E_ONLY_MANIFEST_PREFIX.trim()
        ? process.env.E2E_ONLY_MANIFEST_PREFIX.trim()
        : null;
      const manifestPrefixLike = manifestPrefix ? `${manifestPrefix}%` : null;

      // Hook Universe-Centric Narrative Evolution cascade loop
      if (process.env.DISABLE_UNIVERSE_SCHEDULER !== 'true') {
        try {
          await UniverseScheduler.runCycle();
        } catch (scheduleErr: any) {
          SysLogService.error(`[RalphLoop] UniverseScheduler runCycle failed: ${scheduleErr.message}`);
        }
      }

      this.recoverExpiredLeases(db);
      if (!manifestPrefix) {
        new OperationalControlService().queueDueWork();
      }

      const uploadRetryable = manifestPrefix
        ? db.prepare(`
          SELECT id FROM manifests
          WHERE status = 'UPLOAD_FAILED'
            AND processingStatus = 'UPLOAD_RETRY_SCHEDULED'
            AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'NETWORK', 'UNKNOWN', 'AUTH_REQUIRED')
            AND COALESCE(nextRetryAt, 0) <= ?
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(Date.now(), manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT id FROM manifests
          WHERE status = 'UPLOAD_FAILED'
            AND processingStatus = 'UPLOAD_RETRY_SCHEDULED'
            AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'NETWORK', 'UNKNOWN', 'AUTH_REQUIRED')
            AND COALESCE(nextRetryAt, 0) <= ?
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all(Date.now()) as any[];

      for (const row of uploadRetryable) {
        db.prepare(`
          UPDATE manifests
          SET status = 'GENERATED_ASSET',
              processingStatus = 'ASSET_READY',
              youtubeStatus = 'PLANNED',
              uploadProgress = 0,
              lastError = NULL,
              lastUploadError = NULL,
              leaseUntil = NULL,
              updatedAt = ?
          WHERE id = ?
            AND status = 'UPLOAD_FAILED'
            AND processingStatus = 'UPLOAD_RETRY_SCHEDULED'
        `).run(Date.now(), row.id);
        SysLogService.info(`[RalphLoop] Re-queued upload retry for ${row.id}.`);
      }

      const generating = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE (
              status = 'PLANNED'
              OR (
                status = 'GENERATION_FAILED'
                AND COALESCE(retryCount, 0) < 3
                AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
                AND COALESCE(nextRetryAt, 0) <= ?
              )
            )
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(Date.now(), manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE (
              status = 'PLANNED'
              OR (
                status = 'GENERATION_FAILED'
                AND COALESCE(retryCount, 0) < 3
                AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
                AND COALESCE(nextRetryAt, 0) <= ?
              )
            )
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all(Date.now()) as any[];

      const generationStartedPlatforms = new Set<string>();
      for (const row of generating) {
        const platform = row.preferredPlatform || 'geminigen';
        const platformKey = this.normalizeGenerationPlatformKey(platform);
        if (generationStartedPlatforms.has(platformKey) || RalphLoopOrchestrator.generationPlatformsInFlight.has(platformKey)) {
          SysLogService.info(`[RalphLoop] Generation for ${row.id} deferred; platform ${platformKey} already has a job in this tick.`);
          continue;
        }
        generationStartedPlatforms.add(platformKey);
        RalphLoopOrchestrator.generationPlatformsInFlight.add(platformKey);

        const now = Date.now();
        const claimed = this.claimGenerationLease(db, row.id, now);
        if (!claimed) {
          RalphLoopOrchestrator.generationPlatformsInFlight.delete(platformKey);
          continue;
        }

        const prompt = row.videoPrompt || row.description || 'Fallback prompt';

        let parsedGenome: any = {};
        try {
          if (row.genomeSignature) parsedGenome = JSON.parse(row.genomeSignature);
        } catch {}
        
        const aspect = row.aspectRatio || parsedGenome.aspectRatio || '9:16';
        const durationSec = Number.isFinite(Number(row.targetDurationSeconds)) 
          ? Number(row.targetDurationSeconds) 
          : (parsedGenome.durationSeconds || 9);
        const durationStr = row.targetDuration || parsedGenome.duration || `${durationSec}s`;

        VideoGenerationService.generateVideo(row.id, prompt, platform, {
          aspectRatio: aspect,
          duration: durationStr,
          durationSeconds: durationSec
        })
          .catch((err: any) => {
            const recovery = ErrorSelfHealingService.classify(err.message, Number(row.retryCount) || 0);
            SysLogService.error(`[RalphLoop] Generation failed for ${row.id}: ${err.message}`);
            db.prepare(`
              UPDATE manifests
              SET status = 'GENERATION_FAILED',
                  processingStatus = ?,
                  lastError = ?,
                  errorCategory = ?,
                  nextRetryAt = ?,
                  leaseUntil = NULL,
                  updatedAt = ?,
                  retryCount = COALESCE(retryCount, 0) + 1
              WHERE id = ?
            `).run(
              recovery.retryable ? 'GENERATION_RETRY_SCHEDULED' : 'GENERATION_FAILED',
              err.message,
              recovery.category,
              recovery.nextRetryAt,
              Date.now(),
              row.id
            );
          })
          .finally(() => {
            RalphLoopOrchestrator.generationPlatformsInFlight.delete(platformKey);
          });
      }

      const uploadReady = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'GENERATED_ASSET'
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'GENERATED_ASSET'
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all() as any[];

      for (const row of uploadReady) {
        const quality = VideoAssetQualityService.inspect(row.localVideoPath);
        if (quality.status !== 'PASSED') {
          const recovery = ErrorSelfHealingService.classify(`quality gate: ${quality.reasons.join(', ')}`, Number(row.retryCount) || 0);
          db.prepare(`
            UPDATE manifests
            SET status = 'GENERATION_FAILED',
                processingStatus = ?,
                assetQualityStatus = ?,
                assetQualityJson = ?,
                assetHash = ?,
                lastError = ?,
                errorCategory = ?,
                nextRetryAt = ?,
                updatedAt = ?,
                retryCount = COALESCE(retryCount, 0) + 1
            WHERE id = ?
          `).run(
            recovery.retryable ? 'GENERATION_RETRY_SCHEDULED' : 'QUALITY_GATE_FAILED',
            quality.status,
            JSON.stringify(quality),
            quality.sha256,
            `Generated asset failed quality gate: ${quality.reasons.join(', ')}`,
            recovery.category,
            recovery.nextRetryAt,
            Date.now(),
            row.id
          );
          continue;
        }

        const duplicate = this.findActiveDuplicateAsset(db, row.id, quality.sha256);
        if (duplicate) {
          const duplicateQuality = {
            ...quality,
            status: 'FAILED',
            reasons: [...quality.reasons, 'duplicate_asset'],
            duplicateOfManifestId: duplicate.id,
            duplicateYoutubeUrl: duplicate.youtubeUrl || null
          };
          const message = `Duplicate generated asset already active in publish pipeline: ${duplicate.id}.`;
          db.prepare(`
            UPDATE manifests
            SET status = 'UPLOAD_FAILED',
                youtubeStatus = 'FAILED',
                processingStatus = 'DUPLICATE_ASSET_BLOCKED',
                assetQualityStatus = 'FAILED',
                assetQualityJson = ?,
                assetHash = ?,
                lastError = ?,
                lastUploadError = ?,
                errorCategory = 'QUALITY_GATE',
                nextRetryAt = NULL,
                leaseUntil = NULL,
                updatedAt = ?
            WHERE id = ?
          `).run(JSON.stringify(duplicateQuality), quality.sha256, message, message, Date.now(), row.id);
          SysLogService.warn(`[RalphLoop] Duplicate asset blocked for ${row.id}: ${message}`);
          continue;
        }

        db.prepare(`
          UPDATE manifests
          SET assetQualityStatus = ?,
              assetQualityJson = ?,
              assetHash = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(quality.status, JSON.stringify(quality), quality.sha256, Date.now(), row.id);

        const repairedRow = this.repairMetadataBeforeUpload(db, row);
        if (!repairedRow) {
          const metadataContract = ShortsMetadataContractService.validate(row);
          const message = `YouTube Shorts metadata contract failed and could not be repaired: ${metadataContract.reasons.join(', ')}`;
          db.prepare(`
            UPDATE manifests
            SET status = 'UPLOAD_FAILED',
                youtubeStatus = 'FAILED',
                processingStatus = 'METADATA_CONTRACT_FAILED',
                lastError = ?,
                lastUploadError = ?,
                errorCategory = 'METADATA_CONTRACT',
                metadataContractStatus = 'FAILED',
                metadataRepairJson = ?,
                nextRetryAt = NULL,
                updatedAt = ?
            WHERE id = ?
          `).run(message, message, JSON.stringify(metadataContract), Date.now(), row.id);
          SysLogService.warn(`[RalphLoop] Metadata contract blocked upload for ${row.id}: ${message}`);
          continue;
        }
        Object.assign(row, repairedRow);

        const now = Date.now();
        const claimed = this.claimUploadLease(db, row.id, now);
        if (!claimed) continue;

        this.uploadAsync(row).catch((err: any) => {
          const recovery = ErrorSelfHealingService.classify(err.message, Number(row.retryCount) || 0);
          SysLogService.error(`[RalphLoop] Upload failed for ${row.id}: ${err.message}`);
          db.prepare(`
            UPDATE manifests
            SET status = 'UPLOAD_FAILED',
                youtubeStatus = 'FAILED',
                processingStatus = ?,
                lastError = ?,
                lastUploadError = ?,
                errorCategory = ?,
                nextRetryAt = ?,
                leaseUntil = NULL,
                updatedAt = ?,
                retryCount = COALESCE(retryCount, 0) + 1
            WHERE id = ?
          `).run(
            recovery.retryable ? 'UPLOAD_RETRY_SCHEDULED' : 'UPLOAD_FAILED',
            err.message,
            err.message,
            recovery.category,
            recovery.nextRetryAt,
            Date.now(),
            row.id
          );
        });
      }

      const scheduledRows = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'SCHEDULED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'SCHEDULED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all() as any[];

      for (const row of scheduledRows) {
        if (!this.isScheduledPublishDue(row)) continue;

        db.prepare(`
          UPDATE manifests
          SET status = 'PUBLISH_VERIFYING',
              youtubeStatus = 'PROCESSING',
              processingStatus = 'PUBLISH_VERIFYING',
              lastCheckedAt = 0,
              updatedAt = ?
          WHERE id = ?
        `).run(Date.now(), row.id);
        SysLogService.info(`[RalphLoop] Scheduled publish reached verification window for ${row.id}.`);
      }

      const publishVerifyRows = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISH_VERIFYING'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND COALESCE(lastCheckedAt, 0) < ?
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(Date.now() - 45000, manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISH_VERIFYING'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND COALESCE(lastCheckedAt, 0) < ?
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all(Date.now() - 45000) as any[];

      for (const row of publishVerifyRows) {
        db.prepare(`
          UPDATE manifests
          SET youtubeStatus = 'VERIFYING',
              processingStatus = 'PUBLISH_VERIFYING',
              lastCheckedAt = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(Date.now(), Date.now(), row.id);
        void this.verifyPublishAsync(row);
      }

      const publishedRows = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND COALESCE(ownerCommentStatus, 'PENDING') NOT IN ('POSTED', 'POSTING')
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND COALESCE(ownerCommentStatus, 'PENDING') NOT IN ('POSTED', 'POSTING')
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all() as any[];

      for (const row of publishedRows) {
        db.prepare(`
          UPDATE manifests
          SET ownerCommentStatus = 'POSTING',
              pinnedCommentStatus = 'POSTING',
              commentStatus = 'POSTING',
              updatedAt = ?
          WHERE id = ?
        `).run(Date.now(), row.id);
        void this.igniteAsync(row);
      }

      const ghostRows = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND COALESCE(ownerCommentStatus, 'PENDING') = 'POSTED'
            AND COALESCE(ghostCommentStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED')
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND COALESCE(ownerCommentStatus, 'PENDING') = 'POSTED'
            AND COALESCE(ghostCommentStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED')
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all() as any[];

      for (const row of ghostRows) {
        this.markSecondaryCommentsSkipped(db, row.id);
      }

      const learningRows = manifestPrefix
        ? db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND (
              COALESCE(learningStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED', 'SKIPPED')
              OR (
                learningStatus = 'INSUFFICIENT_SAMPLE'
                AND COALESCE(learningDueAt, lastCheckedAt, 0) <= ?
              )
            )
            AND (
              pinnedComment IS NULL
              OR pinnedComment = ''
              OR COALESCE(ownerCommentStatus, 'PENDING') = 'POSTED'
            )
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
            AND id LIKE ?
        `).all(Date.now() - 6 * 60 * 60 * 1000, manifestPrefixLike) as any[]
        : db.prepare(`
          SELECT * FROM manifests
          WHERE status = 'PUBLISHED'
            AND youtubeUrl IS NOT NULL
            AND youtubeUrl != ''
            AND (
              COALESCE(learningStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED', 'SKIPPED')
              OR (
                learningStatus = 'INSUFFICIENT_SAMPLE'
                AND COALESCE(learningDueAt, lastCheckedAt, 0) <= ?
              )
            )
            AND (
              pinnedComment IS NULL
              OR pinnedComment = ''
              OR COALESCE(ownerCommentStatus, 'PENDING') = 'POSTED'
            )
            AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        `).all(Date.now() - 6 * 60 * 60 * 1000) as any[];

      for (const row of learningRows) {
        const now = Date.now();
        const claimed = this.claimLearningLease(db, row.id, now);
        if (!claimed) continue;
        void this.learnAsync(row);
      }
    } catch (error: any) {
      SysLogService.error(`[RalphLoop] Tick loop fault: ${error.message}`);
    }
  }

  private claimGenerationLease(db: ReturnType<typeof DatabaseService.getInstance>, id: string, now: number): boolean {
    const leaseUntil = now + GENERATION_LEASE_MS;
    const result = db.prepare(`
      UPDATE manifests
      SET status = 'GENERATING',
          workflowOwner = 'RALPH',
          processingStatus = 'GENERATION_RUNNING',
          uploadProgress = 0,
          lastError = NULL,
          leaseUntil = ?,
          updatedAt = ?
      WHERE id = ?
        AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        AND (leaseUntil IS NULL OR leaseUntil < ?)
        AND (
          status = 'PLANNED'
          OR (
            status = 'GENERATION_FAILED'
            AND COALESCE(retryCount, 0) < 3
            AND errorCategory IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
            AND COALESCE(nextRetryAt, 0) <= ?
          )
        )
    `).run(leaseUntil, now, id, now, now) as { changes: number };
    return result.changes > 0;
  }

  private claimUploadLease(db: ReturnType<typeof DatabaseService.getInstance>, id: string, now: number): boolean {
    const leaseUntil = now + UPLOAD_LEASE_MS;
    const result = db.prepare(`
      UPDATE manifests
      SET status = 'UPLOADING_DOM',
          youtubeStatus = 'UPLOADING',
          processingStatus = 'UPLOAD_RUNNING',
          commentStatus = COALESCE(commentStatus, 'PENDING'),
          ownerCommentStatus = COALESCE(ownerCommentStatus, 'PENDING'),
          pinnedCommentStatus = COALESCE(pinnedCommentStatus, 'PENDING'),
          uploadProgress = 0,
          lastError = NULL,
          lastUploadError = NULL,
          errorCategory = NULL,
          nextRetryAt = NULL,
          leaseUntil = ?,
          updatedAt = ?
      WHERE id = ?
        AND status = 'GENERATED_ASSET'
        AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        AND (leaseUntil IS NULL OR leaseUntil < ?)
    `).run(leaseUntil, now, id, now) as { changes: number };
    return result.changes > 0;
  }

  private claimLearningLease(db: ReturnType<typeof DatabaseService.getInstance>, id: string, now: number): boolean {
    const leaseUntil = now + LEARNING_LEASE_MS;
    const result = db.prepare(`
      UPDATE manifests
      SET learningStatus = 'PROCESSING',
          leaseUntil = ?,
          updatedAt = ?
      WHERE id = ?
        AND status = 'PUBLISHED'
        AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
        AND (leaseUntil IS NULL OR leaseUntil < ?)
        AND (
          COALESCE(learningStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED', 'SKIPPED')
          OR (
            learningStatus = 'INSUFFICIENT_SAMPLE'
            AND COALESCE(learningDueAt, lastCheckedAt, 0) <= ?
          )
        )
    `).run(leaseUntil, now, id, now, now) as { changes: number };
    return result.changes > 0;
  }

  private recoverExpiredLeases(db: ReturnType<typeof DatabaseService.getInstance>) {
    const now = Date.now();
    db.prepare(`
      UPDATE manifests
      SET status = 'GENERATION_FAILED',
          processingStatus = 'GENERATION_FAILED',
          lastError = 'Generation lease expired before completion.',
          errorCategory = COALESCE(errorCategory, 'UNKNOWN'),
          leaseUntil = NULL,
          nextRetryAt = COALESCE(nextRetryAt, ?),
          updatedAt = ?
      WHERE status = 'GENERATING'
        AND COALESCE(leaseUntil, 0) > 0
        AND leaseUntil <= ?
    `).run(now, now, now);

    db.prepare(`
      UPDATE manifests
      SET status = 'UPLOAD_FAILED',
          youtubeStatus = 'FAILED',
          processingStatus = 'UPLOAD_FAILED',
          lastError = 'Upload lease expired before completion.',
          lastUploadError = 'Upload lease expired before completion.',
          errorCategory = COALESCE(errorCategory, 'UNKNOWN'),
          leaseUntil = NULL,
          nextRetryAt = COALESCE(nextRetryAt, ?),
          updatedAt = ?
      WHERE status = 'UPLOADING_DOM'
        AND COALESCE(leaseUntil, 0) > 0
        AND leaseUntil <= ?
    `).run(now, now, now);

    db.prepare(`
      UPDATE manifests
      SET learningStatus = 'FAILED',
          processingStatus = 'LEARNING_FAILED',
          lastError = 'Learning lease expired before completion.',
          leaseUntil = NULL,
          updatedAt = ?
      WHERE learningStatus = 'PROCESSING'
        AND COALESCE(leaseUntil, 0) > 0
        AND leaseUntil <= ?
    `).run(now, now);
  }

  private isScheduledPublishDue(row: any): boolean {
    if (process.env.E2E_REAL_MODE === 'false') return true;
    const scheduledAt = row.scheduledAtUtc
      ? Date.parse(row.scheduledAtUtc)
      : row.scheduledDate && row.scheduledTime
        ? Date.parse(`${row.scheduledDate}T${row.scheduledTime}`)
        : 0;

    if (!Number.isFinite(scheduledAt) || scheduledAt <= 0) return true;
    return scheduledAt <= Date.now();
  }

  private async verifyPublishAsync(row: any) {
    const db = DatabaseService.getInstance();
    try {
      const verification = await this.verifyPublicVideo(row.youtubeUrl, row.title || row.id);
      db.prepare(`
        UPDATE manifests
        SET status = 'PUBLISHED',
            youtubeStatus = 'PUBLISHED',
            processingStatus = 'PUBLISHED',
            publishedAt = COALESCE(publishedAt, ?),
            lastError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            retryCount = 0,
            leaseUntil = NULL,
            lastCheckedAt = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(Date.now(), Date.now(), Date.now(), row.id);
      SysLogService.info(`[RalphLoop] Public YouTube verification passed for ${row.id}: ${JSON.stringify(verification)}`);

      // 🚀 [AUTOMATION] Phase 3: Automatically spawn Swarm Cold-Start Seeding Matrix
      try {
        const { spawn } = require('child_process');
        SysLogService.info(`[RalphLoop] 👥 Triggering automatic Swarm Cold-Start Seeding for ${row.id} at: ${row.youtubeUrl}`);
        const seederProcess = spawn('npx', ['tsx', 'scripts/swarm_coldstart_seeder.ts', row.youtubeUrl], {
          cwd: process.cwd(),
          detached: true,
          stdio: 'ignore',
          shell: true
        });
        seederProcess.unref();
        SysLogService.info(`[RalphLoop] 👥 Swarm Seeder spawned successfully in background for manifest ${row.id}.`);
      } catch (seederErr: any) {
        SysLogService.error(`[RalphLoop] ❌ Failed to spawn background Swarm Seeder: ${seederErr.message}`);
      }
    } catch (e: any) {
      db.prepare(`
        UPDATE manifests
        SET youtubeStatus = 'PROCESSING',
            processingStatus = 'PUBLISH_VERIFYING',
            lastError = ?,
            lastCheckedAt = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(e.message, Date.now(), Date.now(), row.id);
      SysLogService.warn(`[RalphLoop] Public YouTube verification pending for ${row.id}: ${e.message}`);
    }
  }

  private async verifyPublicVideo(youtubeUrl: string, expectedTitle: string) {
    if (process.env.E2E_REAL_MODE === 'false') {
      SysLogService.warn(`[RalphLoop] Non-REAL_MODE: Bypassing public video verification for ${youtubeUrl}`);
      return {
        url: youtubeUrl,
        pageTitle: expectedTitle,
        titleMatched: true,
        bodySample: 'Mocked video verification for synthetic run.'
      };
    }

    const oEmbed = await this.verifyPublicVideoOEmbed(youtubeUrl, expectedTitle).catch(() => null);
    if (oEmbed) return oEmbed;

    const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    try {
      await page.goto(youtubeUrl, { waitUntil: 'commit', timeout: 45000 });
      await page.waitForTimeout(5000);
      const bodyText = await page.locator('body').innerText({ timeout: 15000 }).catch(() => '');
      const pageTitle = await page.title().catch(() => '');
      const blocked = /video unavailable|private video|sign in to confirm|this video is unavailable|removed by the uploader/i.test(bodyText);
      if (blocked || !bodyText.trim()) {
        throw new Error(`Published video is not publicly viewable yet: ${youtubeUrl}`);
      }

      const titleMatched = this.titleMatches(pageTitle, expectedTitle);
      if (!titleMatched) {
        throw new Error(`Published video title mismatch. expected="${expectedTitle}" actual="${pageTitle}"`);
      }

      return {
        url: page.url(),
        pageTitle,
        titleMatched,
        bodySample: bodyText.replace(/\s+/g, ' ').slice(0, 200)
      };
    } finally {
      await browser.close();
    }
  }

  private async verifyPublicVideoOEmbed(youtubeUrl: string, expectedTitle: string) {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
    const response = await fetch(endpoint, { redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`YouTube oEmbed public verification failed with HTTP ${response.status}.`);
    }

    const data = await response.json() as { title?: string; author_name?: string; provider_name?: string };
    if (!data.title) {
      throw new Error('YouTube oEmbed public verification returned no title.');
    }

    const titleMatched = this.titleMatches(data.title, expectedTitle);
    if (!titleMatched) {
      throw new Error(`YouTube oEmbed title mismatch. expected="${expectedTitle}" actual="${data.title}"`);
    }

    return {
      url: youtubeUrl,
      pageTitle: data.title,
      provider: data.provider_name || 'YouTube',
      authorName: data.author_name || '',
      titleMatched,
      bodySample: `oEmbed public title: ${data.title}`
    };
  }

  private titleMatches(actualTitle: string, expectedTitle: string): boolean {
    const actual = String(actualTitle || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const expected = String(expectedTitle || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!actual || !expected) return false;
    const probe = expected.slice(0, Math.min(40, Math.max(12, expected.length)));
    return actual.includes(probe);
  }

  private async uploadAsync(row: any) {
    const db = DatabaseService.getInstance();
    if (process.env.E2E_REAL_MODE === 'false') {
      SysLogService.warn(`[RalphLoop] Non-REAL_MODE: Bypassing physical YouTube upload for ${row.id}`);
      
      const mockVideoId = `synth_${Date.now()}`;
      const mockUrl = `https://youtu.be/${mockVideoId}`;

      if (row.scheduledAtUtc || (row.scheduledDate && row.scheduledTime)) {
        db.prepare(`
          UPDATE manifests
          SET status = 'SCHEDULED',
              youtubeStatus = 'SCHEDULED',
              processingStatus = 'SCHEDULED',
              youtubeUrl = ?,
              youtubeVideoId = ?,
              videoPath = ?,
              uploadProgress = 100,
              lastError = NULL,
              lastUploadError = NULL,
              errorCategory = NULL,
              nextRetryAt = NULL,
              retryCount = 0,
              leaseUntil = NULL,
              lastCheckedAt = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(mockUrl, mockVideoId, mockUrl, Date.now(), Date.now(), row.id);
      } else {
        db.prepare(`
          UPDATE manifests
          SET status = 'PUBLISH_VERIFYING',
              youtubeStatus = 'PROCESSING',
              processingStatus = 'PROCESSING',
              youtubeUrl = ?,
              youtubeVideoId = ?,
              videoPath = ?,
              uploadProgress = 100,
              lastError = NULL,
              lastUploadError = NULL,
              errorCategory = NULL,
              nextRetryAt = NULL,
              retryCount = 0,
              leaseUntil = NULL,
              lastCheckedAt = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(mockUrl, mockVideoId, mockUrl, Date.now(), Date.now(), row.id);
      }
      return;
    }

    const uploader = new MatrixUploader(row.channelId || 'KAREN_AI');
    let isShort = true;
    try {
      const sig = JSON.parse(row.genomeSignature || '{}');
      if (sig.aspectRatio === '16:9') isShort = false;
    } catch {}

    try {
      const result = await uploader.uploadAndIgnite(
        row.localVideoPath,
        row.channelId || 'KAREN_AI',
        row.title,
        row.description || '',
        row.pinnedComment || '',
        row.scheduledDate,
        row.scheduledTime,
        (progress: number, statusText: string) => {
          db.prepare(`
            UPDATE manifests
            SET uploadProgress = ?,
                processingStatus = ?,
                leaseUntil = ?,
              updatedAt = ?
            WHERE id = ?
          `).run(progress, statusText, Date.now() + UPLOAD_LEASE_MS, Date.now(), row.id);
        },
        {
          tags: this.parseList(row.tags),
          playlists: this.parseList(row.playlists),
          alteredContent: 'YES',
          scheduledAtUtc: row.scheduledAtUtc || null,
          strictMetadata: isShort
        }
      );

      if (!result.youtubeUrl || !result.youtubeVideoId) {
        throw new Error('Physical YouTube upload not confirmed with a real youtubeVideoId.');
      }

      if (row.scheduledAtUtc || (row.scheduledDate && row.scheduledTime)) {
        db.prepare(`
          UPDATE manifests
          SET status = 'SCHEDULED',
              youtubeStatus = 'SCHEDULED',
              processingStatus = 'SCHEDULED',
              youtubeUrl = ?,
              youtubeVideoId = ?,
              videoPath = ?,
              uploadProgress = 100,
              lastError = NULL,
              lastUploadError = NULL,
              errorCategory = NULL,
              nextRetryAt = NULL,
              retryCount = 0,
              leaseUntil = NULL,
              lastCheckedAt = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(result.youtubeUrl, result.youtubeVideoId, result.youtubeUrl, Date.now(), Date.now(), row.id);
      } else {
        db.prepare(`
          UPDATE manifests
          SET status = 'PUBLISH_VERIFYING',
              youtubeStatus = 'PROCESSING',
              processingStatus = 'PROCESSING',
              youtubeUrl = ?,
              youtubeVideoId = ?,
              videoPath = ?,
              uploadProgress = 100,
              lastError = NULL,
              lastUploadError = NULL,
              errorCategory = NULL,
              nextRetryAt = NULL,
              retryCount = 0,
              leaseUntil = NULL,
              lastCheckedAt = ?,
              updatedAt = ?
          WHERE id = ?
        `).run(result.youtubeUrl, result.youtubeVideoId, result.youtubeUrl, Date.now(), Date.now(), row.id);
      }
    } finally {
      await uploader.cleanup();
    }
  }

  private async igniteAsync(row: any) {
    try {
      if (process.env.E2E_REAL_MODE === 'false') {
        SysLogService.warn(`[RalphLoop] Non-REAL_MODE: Bypassing owner comment/pin for ${row.id}`);
        const db = DatabaseService.getInstance();
        db.prepare(`
          UPDATE manifests
          SET ownerCommentStatus = 'POSTED',
              pinnedCommentStatus = 'POSTED',
              commentStatus = 'POSTED',
              ghostCommentStatus = CASE
                WHEN COALESCE(ghostCommentStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED') THEN 'SKIPPED'
                ELSE ghostCommentStatus
              END,
              growthComplianceStatus = 'OWNER_ONLY',
              growthComplianceNotes = 'Owner-authenticated comment and pin only (Mocked); secondary comment swarm not used.',
              lastError = NULL,
              lastCommentError = NULL,
              updatedAt = ?
          WHERE id = ?
        `).run(Date.now(), row.id);
        SysLogService.info(`[RalphLoop] Owner comment posted (Mocked) for ${row.id}`);
        return;
      }

      const videoUrl = row.youtubeUrl || row.videoPath;
      const defaultPin = `AI 居然还会这么反击？[时间戳00:15] 差点没把我笑死😂 如果你喜欢这个系列，请帮我点个订阅！下一期更炸裂！👇`;
      const commentToPost = (row.pinnedComment && row.pinnedComment.trim()) ? row.pinnedComment : defaultPin;
      const commentResult = await AutoCommentService.postInitialComments(videoUrl, row.channelId || 'KAREN_AI', commentToPost);
      const pinnedStatus = commentResult.posted ? 'POSTED' : 'FAILED';
      const pinError = !commentResult.posted
        ? (commentResult.error || 'Owner comment posted, but pinning failed.')
        : null;
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET ownerCommentStatus = 'POSTED',
            pinnedCommentStatus = ?,
            commentStatus = 'POSTED',
            ghostCommentStatus = CASE
              WHEN COALESCE(ghostCommentStatus, 'PENDING') IN ('PENDING', 'NOT_REQUESTED') THEN 'SKIPPED'
              ELSE ghostCommentStatus
            END,
            growthComplianceStatus = 'OWNER_ONLY',
            growthComplianceNotes = 'Owner-authenticated comment and pin only; secondary comment swarm not used.',
            lastError = NULL,
            lastCommentError = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(pinnedStatus, pinError, Date.now(), row.id);
      SysLogService.info(`[RalphLoop] Owner comment posted for ${row.id}`);
    } catch (e: any) {
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET ownerCommentStatus = 'FAILED',
            pinnedCommentStatus = 'FAILED',
            commentStatus = 'FAILED',
            lastError = ?,
            lastCommentError = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(e.message, e.message, Date.now(), row.id);
      SysLogService.error(`[RalphLoop] Owner comment failed for ${row.id}: ${e.message}`);
    }
  }

  private parseList(value: any): string[] {
    if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
    if (typeof value !== 'string' || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean);
    } catch {}
    return value.split(',').map(item => item.trim()).filter(Boolean);
  }

  private normalizeGenerationPlatformKey(platform: unknown): string {
    return String(platform || 'geminigen').trim().toLowerCase().replace(/[\s_-]+/g, '') || 'geminigen';
  }

  private repairMetadataBeforeUpload(db: ReturnType<typeof DatabaseService.getInstance>, row: any): any | null {
    const current = ShortsMetadataContractService.validate(row);
    if (current.passed) {
      db.prepare(`
        UPDATE manifests
        SET metadataContractStatus = 'PASSED',
            metadataRepairJson = ?,
            metadataRepairedAt = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(JSON.stringify({ validation: current }), Date.now(), row.id);
      return { ...row, metadataContractStatus: 'PASSED', metadataRepairJson: JSON.stringify({ validation: current }), metadataRepairedAt: null };
    }

    const repair = ShortsMetadataContractService.repair(row, db);
    if (!repair.validation.passed) return null;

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
          processingStatus = 'METADATA_REPAIRED_BEFORE_UPLOAD',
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
      Date.now(),
      Date.now(),
      row.id
    );
    SysLogService.info(`[RalphLoop] Metadata contract repaired before upload for ${row.id}.`);
    return { ...row, ...repair.repaired };
  }

  private findActiveDuplicateAsset(db: ReturnType<typeof DatabaseService.getInstance>, manifestId: string, assetHash: string | null): any | null {
    if (!assetHash) return null;
    return db.prepare(`
      SELECT id, youtubeUrl, status
      FROM manifests
      WHERE id != ?
        AND assetHash = ?
        AND status IN ('UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
      ORDER BY updatedAt DESC
      LIMIT 1
    `).get(manifestId, assetHash) as any || null;
  }

  private markSecondaryCommentsSkipped(db: ReturnType<typeof DatabaseService.getInstance>, manifestId: string) {
    db.prepare(`
      UPDATE manifests
      SET ghostCommentStatus = 'SKIPPED',
          growthComplianceStatus = 'OWNER_ONLY',
          growthComplianceNotes = 'Secondary comment swarm disabled by compliance policy.',
          updatedAt = ?
      WHERE id = ?
    `).run(Date.now(), manifestId);
  }


  private async learnAsync(row: any) {
    try {
      const db = DatabaseService.getInstance();
      const manifest = db.prepare('SELECT * FROM manifests WHERE id = ?').get(row.id) as any;
      await new ManifestLearningService().observePublishedManifest(manifest || row);
      db.prepare('UPDATE manifests SET leaseUntil = NULL, updatedAt = ? WHERE id = ?').run(Date.now(), row.id);
      SysLogService.info(`[RalphLoop] Learning feedback completed for ${row.id}`);
    } catch (e: any) {
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET learningStatus = 'FAILED',
            lastError = ?,
            leaseUntil = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(e.message, Date.now(), row.id);
      SysLogService.error(`[RalphLoop] Learning feedback failed for ${row.id}: ${e.message}`);
    }
  }
}
