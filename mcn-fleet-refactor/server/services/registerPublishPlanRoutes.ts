import { Express } from 'express';
import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { DopamineService } from './dopamineService';

function toUtcIso(date?: string, time?: string): string | null {
  if (!date || !time) return null;
  const normalized = /am|pm/i.test(time) ? new Date(`${date} ${time}`) : new Date(`${date}T${time}`);
  if (Number.isNaN(normalized.getTime())) return null;
  return normalized.toISOString();
}

export function registerPublishPlanRoutes(app: Express, dopamineService: DopamineService) {
  app.post('/api/ypp/generate', async (req, res) => {
    const prompt = req.body.prompt || 'Generate a single viral video plan as strict JSON with title, description, pinnedComment, scheduledDate, scheduledTime, videoPrompt, preferredPlatform, viralData.';
    try {
      const lethalData = await dopamineService.generateLethalContent(prompt);
      const content = lethalData?.content || {};
      const planId = `PLAN_${Date.now()}`;
      const db = DatabaseService.getInstance();
      db.prepare(`
        INSERT INTO manifests (
          id, channelId, title, description, pinnedComment, status,
          scheduledDate, scheduledTime, scheduledAtUtc,
          commentStatus, ownerCommentStatus,
          preferredPlatform, youtubeStatus, workflowOwner,
          timestamp, videoPrompt, lastError
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        planId,
        'KAREN_AI',
        content.title || 'Unknown Title',
        content.description || '',
        content.pinnedComment || '',
        'PLANNED',
        content.scheduledDate || null,
        content.scheduledTime || null,
        toUtcIso(content.scheduledDate, content.scheduledTime),
        'PENDING',
        'PENDING',
        content.preferredPlatform || 'geminigen',
        'PLANNED',
        'RALPH',
        Date.now(),
        content.videoPrompt || content.description || '',
        null,
      );

      res.json({
        status: 'success',
        data: {
          predicted_apv: 1.35,
          plan_id: planId,
          action: 'DEPLOY_LETHAL_ASSET',
          content,
        },
      });
    } catch (error: any) {
      SysLogService.error('[PublishPlanRoutes] Generate failed', { error: error.message });
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

  app.get('/api/ypp/plan', async (_req, res) => {
    try {
      const db = DatabaseService.getInstance();
      const rows = db.prepare(`
        SELECT
          id,
          channelId,
          title,
          status,
          scheduledDate,
          scheduledTime,
          scheduledAtUtc,
          youtubeUrl,
          youtubeVideoId,
          youtubeStatus,
          processingStatus,
          ownerCommentStatus,
          preferredPlatform,
          publishedAt,
          retryCount,
          lastError
        FROM manifests
        ORDER BY timestamp DESC
        LIMIT 50
      `).all() as any[];

      res.json({
        status: 'success',
        data: rows.map(row => ({
          ...row,
          videoUrl: row.youtubeUrl,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
}
