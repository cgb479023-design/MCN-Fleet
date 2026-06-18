import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { AutoCommentService } from './AutoCommentService';
import { GhostCommentService } from './GhostCommentService';
import { DopamineService } from './dopamineService';

export class EngagementService {
    private db = DatabaseService.getInstance();

    public async processEngagementQueue() {
        const rows = this.db.prepare(`
            SELECT * FROM manifests
            WHERE status = 'PUBLISHED'
              AND (ownerCommentStatus = 'PENDING' OR ghostCommentStatus = 'PENDING')
              AND youtubeUrl IS NOT NULL
            LIMIT 5
        `).all() as any[];

        for (const row of rows) {
            try {
                SysLogService.info(`[Engagement] Processing engagement for ${row.id} (${row.youtubeUrl})`);

                // 1. Owner Comment (First comment + Pin)
                if (row.ownerCommentStatus === 'PENDING') {
                    this.updateStatus(row.id, 'ownerCommentStatus', 'POSTING');
                    const result = await AutoCommentService.postInitialComments(
                        row.youtubeUrl,
                        row.channelId || 'KAREN_AI',
                        row.pinnedComment || '⚠️ Anomaly detected! What do you see? 👇'
                    );
                    
                    if (result.posted) {
                        this.updateStatus(row.id, 'ownerCommentStatus', 'POSTED');
                    } else {
                        this.updateStatus(row.id, 'ownerCommentStatus', 'FAILED', result.error);
                    }
                }

                // 2. Ghost Swarm (Puppet engagement)
                if (row.ghostCommentStatus === 'PENDING' && row.ownerCommentStatus === 'POSTED') {
                    const dopamine = new DopamineService();
                    const postedCount = await dopamine.deployGhostFleet(
                        row.channelId || 'KAREN_AI',
                        row.youtubeUrl,
                        5,
                        { title: row.title, pinnedComment: row.pinnedComment }
                    );

                    if (postedCount > 0) {
                        this.updateStatus(row.id, 'ghostCommentStatus', 'POSTED', `Posted ${postedCount} comments.`);
                    } else {
                        this.updateStatus(row.id, 'ghostCommentStatus', 'FAILED', 'No comments posted by ghost fleet.');
                    }
                }

            } catch (error: any) {
                SysLogService.error(`[Engagement] Failed to process ${row.id}: ${error.message}`);
            }
        }
    }

    private updateStatus(id: string, field: string, status: string, error?: string) {
        this.db.prepare(`
            UPDATE manifests
            SET ${field} = ?,
                lastCommentError = ?,
                updatedAt = ?
            WHERE id = ?
        `).run(status, error || null, Date.now(), id);
    }
}
