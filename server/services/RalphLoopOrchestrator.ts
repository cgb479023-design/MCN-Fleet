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
        SysLogService.info('[RalphLoop] Orchestrator online. Monitoring plan manifestations...');
        this.interval = setInterval(() => this.tick(), 15000);
        this.tick();
    }

    public stop() {
        this.isRunning = false;
        if (this.interval) clearInterval(this.interval);
        SysLogService.info('[RalphLoop] Orchestrator halted.');
    }

    private async tick() {
        try {
            const db = DatabaseService.getInstance();

            // 1) GENERATING -> GENERATED (Ralph-owned queue)
            const reqGen = db.prepare("SELECT * FROM manifests WHERE status = 'GENERATING' AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)").all() as any[];
            for (const row of reqGen) {
                db.prepare("UPDATE manifests SET status = 'PROCESSING' WHERE id = ?").run(row.id);
                SysLogService.info(`[RalphLoop] Engaging generation for manifest: ${row.id}`);

                VideoGenerationService.generateVideo(
                    row.id,
                    row.description || row.videoPrompt || 'Fallback prompt',
                    row.preferredPlatform || 'xiaoyunque'
                ).catch((err: any) => {
                    SysLogService.error(`[RalphLoop] Generation failed for ${row.id}: ${err.message}`);
                    db.prepare("UPDATE manifests SET status = 'FAILED' WHERE id = ?").run(row.id);
                });
            }

            // 2) GENERATED -> UPLOADING -> SCHEDULED/PUBLISHED
            const readyRows = db.prepare("SELECT * FROM manifests WHERE status = 'GENERATED' AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)").all() as any[];
            for (const row of readyRows) {
                db.prepare("UPDATE manifests SET status = 'UPLOADING', youtubeStatus = 'UPLOADING', commentStatus = COALESCE(commentStatus, 'PENDING') WHERE id = ?").run(row.id);
                SysLogService.info(`[RalphLoop] Matrix uploader booting for ${row.id} via node ${row.channelId}`);

                this.uploadAsync(row).catch(err => {
                    SysLogService.error(`[RalphLoop] Upload failed for ${row.id}: ${err.message}`);
                    db.prepare("UPDATE manifests SET status = 'GENERATED', youtubeStatus = 'FAILED' WHERE id = ?").run(row.id);
                });
            }

            // 3) SCHEDULED -> PUBLISHED (verify real YouTube state + comments)
            const scheduledRows = db.prepare("SELECT * FROM manifests WHERE status = 'SCHEDULED' AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)").all() as any[];
            const now = new Date();

            for (const row of scheduledRows) {
                if (!row.scheduledDate || !row.scheduledTime) continue;

                const targetDate = this.parseScheduleDate(row.scheduledDate, row.scheduledTime);
                if (!targetDate) {
                    SysLogService.warn(`[RalphLoop] Invalid schedule format for ${row.id}: ${row.scheduledDate} ${row.scheduledTime}`);
                    continue;
                }

                if (now <= targetDate) continue;

                const isPublic = await this.verifyYouTubePublished(row.videoPath);
                if (!isPublic) {
                    db.prepare("UPDATE manifests SET youtubeStatus = 'SCHEDULED' WHERE id = ?").run(row.id);
                    SysLogService.info(`[RalphLoop] ${row.id} reached schedule time but YouTube not public yet.`);
                    continue;
                }

                db.prepare("UPDATE manifests SET status = 'PUBLISHED', youtubeStatus = 'PUBLISHED', publishedAt = ? WHERE id = ?").run(Date.now(), row.id);
                SysLogService.info(`[RalphLoop] ${row.id} transitioned to PUBLISHED after YouTube verification.`);

                if (row.videoPath && row.pinnedComment && row.commentStatus !== 'POSTED') {
                    db.prepare("UPDATE manifests SET commentStatus = 'POSTING' WHERE id = ?").run(row.id);
                    this.igniteAsync(row);
                }
            }
        } catch (error: any) {
            SysLogService.error(`[RalphLoop] Tick loop fault: ${error.message}`);
        }
    }

    private async uploadAsync(row: any) {
        const uploader = new MatrixUploader(row.channelId || 'KAREN_AI');
        try {
            const uploadedUrl = await uploader.uploadAndIgnite(
                row.videoPath,
                row.channelId || 'KAREN_AI',
                row.title,
                row.description || '',
                row.pinnedComment || '',
                row.scheduledDate,
                row.scheduledTime
            );

            if (!uploadedUrl || uploadedUrl.includes('GHOST_')) {
                throw new Error(`Physical YouTube upload not confirmed. URL=${uploadedUrl || 'empty'}`);
            }

            const db = DatabaseService.getInstance();
            if (row.scheduledDate && row.scheduledTime) {
                db.prepare("UPDATE manifests SET status = 'SCHEDULED', videoPath = ?, youtubeStatus = 'SCHEDULED' WHERE id = ?").run(uploadedUrl, row.id);
                SysLogService.info(`[RalphLoop] ${row.id} scheduled successfully. ${uploadedUrl}`);
            } else {
                db.prepare("UPDATE manifests SET status = 'PUBLISHED', videoPath = ?, youtubeStatus = 'PUBLISHED', publishedAt = ? WHERE id = ?").run(uploadedUrl, Date.now(), row.id);
                SysLogService.info(`[RalphLoop] ${row.id} published successfully. ${uploadedUrl}`);
            }
        } finally {
            await uploader.cleanup();
        }
    }

    private async igniteAsync(row: any) {
        try {
            SysLogService.info(`[RalphLoop] Igniting launch comments for ${row.videoPath}`);
            await AutoCommentService.postInitialComments(row.videoPath, row.channelId || 'KAREN_AI', row.pinnedComment);
            const db = DatabaseService.getInstance();
            db.prepare("UPDATE manifests SET commentStatus = 'POSTED' WHERE id = ?").run(row.id);
        } catch (e: any) {
            const db = DatabaseService.getInstance();
            db.prepare("UPDATE manifests SET commentStatus = 'FAILED' WHERE id = ?").run(row.id);
            SysLogService.error(`[RalphLoop] Comment ignition failed for ${row.id}: ${e.message}`);
        }
    }

    private parseScheduleDate(scheduledDate: string, scheduledTime: string): Date | null {
        try {
            const upper = scheduledTime.toUpperCase();
            const date = upper.includes('AM') || upper.includes('PM')
                ? new Date(`${scheduledDate} ${scheduledTime}`)
                : new Date(`${scheduledDate}T${scheduledTime}`);
            if (Number.isNaN(date.getTime())) return null;
            return date;
        } catch {
            return null;
        }
    }

    private async verifyYouTubePublished(videoUrl?: string): Promise<boolean> {
        if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) return false;
        try {
            const response = await fetch(videoUrl, { redirect: 'follow' });
            if (!response.ok) return false;
            const html = await response.text();
            const unavailable = /video unavailable|private video|premieres in|scheduled|not available/i.test(html);
            return !unavailable;
        } catch {
            return false;
        }
    }
}
