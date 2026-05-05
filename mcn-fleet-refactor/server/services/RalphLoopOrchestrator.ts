import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { VideoGenerationService } from './VideoGenerationService';
import { MatrixUploader } from '../matrix/MatrixUploader';
import { AutoCommentService } from './AutoCommentService';

export class RalphLoopOrchestrator {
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

      const generating = db.prepare(`
        SELECT * FROM manifests
        WHERE status IN ('PLANNED', 'GENERATING')
          AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
      `).all() as any[];

      for (const row of generating) {
        db.prepare(`
          UPDATE manifests
          SET status = 'GENERATING',
              workflowOwner = 'RALPH',
              processingStatus = 'GENERATION_RUNNING',
              lastError = NULL
          WHERE id = ?
        `).run(row.id);

        const prompt = row.videoPrompt || row.description || 'Fallback prompt';
        const platform = row.preferredPlatform || 'geminigen';

        VideoGenerationService.generateVideo(row.id, prompt, platform).catch((err: any) => {
          SysLogService.error(`[RalphLoop] Generation failed for ${row.id}: ${err.message}`);
          db.prepare(`
            UPDATE manifests
            SET status = 'GENERATION_FAILED',
                processingStatus = 'GENERATION_FAILED',
                lastError = ?,
                retryCount = COALESCE(retryCount, 0) + 1
            WHERE id = ?
          `).run(err.message, row.id);
        });
      }

      const uploadReady = db.prepare(`
        SELECT * FROM manifests
        WHERE status = 'GENERATED_ASSET'
          AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
      `).all() as any[];

      for (const row of uploadReady) {
        db.prepare(`
          UPDATE manifests
          SET status = 'UPLOADING_DOM',
              youtubeStatus = 'UPLOADING',
              processingStatus = 'UPLOAD_RUNNING',
              commentStatus = COALESCE(commentStatus, 'PENDING'),
              ownerCommentStatus = COALESCE(ownerCommentStatus, 'PENDING'),
              lastError = NULL
          WHERE id = ?
        `).run(row.id);

        this.uploadAsync(row).catch((err: any) => {
          SysLogService.error(`[RalphLoop] Upload failed for ${row.id}: ${err.message}`);
          db.prepare(`
            UPDATE manifests
            SET status = 'UPLOAD_FAILED',
                youtubeStatus = 'FAILED',
                processingStatus = 'UPLOAD_FAILED',
                lastError = ?,
                retryCount = COALESCE(retryCount, 0) + 1
            WHERE id = ?
          `).run(err.message, row.id);
        });
      }

      const publishedRows = db.prepare(`
        SELECT * FROM manifests
        WHERE status = 'PUBLISHED'
          AND pinnedComment IS NOT NULL
          AND pinnedComment != ''
          AND COALESCE(ownerCommentStatus, 'PENDING') NOT IN ('POSTED', 'POSTING')
          AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
      `).all() as any[];

      for (const row of publishedRows) {
        db.prepare(`
          UPDATE manifests
          SET ownerCommentStatus = 'POSTING', commentStatus = 'POSTING'
          WHERE id = ?
        `).run(row.id);
        void this.igniteAsync(row);
      }
    } catch (error: any) {
      SysLogService.error(`[RalphLoop] Tick loop fault: ${error.message}`);
    }
  }

  private async uploadAsync(row: any) {
    const db = DatabaseService.getInstance();
    const uploader = new MatrixUploader(row.channelId || 'KAREN_AI');
    try {
      const result = await uploader.uploadAndIgnite(
        row.localVideoPath,
        row.channelId || 'KAREN_AI',
        row.title,
        row.description || '',
        row.pinnedComment || '',
        row.scheduledDate,
        row.scheduledTime,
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
              lastCheckedAt = ?
          WHERE id = ?
        `).run(result.youtubeUrl, result.youtubeVideoId, result.youtubeUrl, Date.now(), row.id);
      } else {
        db.prepare(`
          UPDATE manifests
          SET status = 'PUBLISH_VERIFYING',
              youtubeStatus = 'PROCESSING',
              processingStatus = 'PROCESSING',
              youtubeUrl = ?,
              youtubeVideoId = ?,
              videoPath = ?,
              lastCheckedAt = ?
          WHERE id = ?
        `).run(result.youtubeUrl, result.youtubeVideoId, result.youtubeUrl, Date.now(), row.id);
      }
    } finally {
      await uploader.cleanup();
    }
  }

  private async igniteAsync(row: any) {
    try {
      const videoUrl = row.youtubeUrl || row.videoPath;
      await AutoCommentService.postInitialComments(videoUrl, row.channelId || 'KAREN_AI', row.pinnedComment);
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET ownerCommentStatus = 'POSTED', commentStatus = 'POSTED', lastError = NULL
        WHERE id = ?
      `).run(row.id);
      SysLogService.info(`[RalphLoop] Owner comment posted for ${row.id}`);
    } catch (e: any) {
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET ownerCommentStatus = 'FAILED', commentStatus = 'FAILED', lastError = ?
        WHERE id = ?
      `).run(e.message, row.id);
      SysLogService.error(`[RalphLoop] Owner comment failed for ${row.id}: ${e.message}`);
    }
  }
}
