import { google } from 'googleapis';
import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';

export class YouTubeSyncWorker {
  private interval: NodeJS.Timeout | null = null;
  private isRunning = false;

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.interval = setInterval(() => void this.tick(), 120000);
    void this.tick();
    SysLogService.info('[YouTubeSync] Worker online.');
  }

  public stop() {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  private getClient() {
    const accessToken = process.env.YOUTUBE_ACCESS_TOKEN;
    if (!accessToken) throw new Error('YOUTUBE_ACCESS_TOKEN is required for YouTubeSyncWorker');
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    return google.youtube({ version: 'v3', auth });
  }

  private async tick() {
    try {
      const db = DatabaseService.getInstance();
      const rows = db.prepare(`
        SELECT * FROM manifests
        WHERE youtubeVideoId IS NOT NULL
          AND youtubeVideoId != ''
          AND status IN ('PUBLISH_VERIFYING', 'SCHEDULED', 'UPLOADING_DOM', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
        ORDER BY timestamp DESC
        LIMIT 100
      `).all() as any[];

      if (!rows.length) return;

      const youtube = this.getClient();
      const batches: any[][] = [];
      for (let i = 0; i < rows.length; i += 25) batches.push(rows.slice(i, i + 25));

      for (const batch of batches) {
        const ids = batch.map(row => row.youtubeVideoId).join(',');
        const response = await youtube.videos.list({
          part: ['status', 'processingDetails', 'snippet'],
          id: [ids],
          maxResults: 25,
        });

        const byId = new Map((response.data.items || []).map(item => [item.id, item]));

        for (const row of batch) {
          const video = byId.get(row.youtubeVideoId);
          if (!video) {
            db.prepare(`
              UPDATE manifests
              SET status = 'NEEDS_REVIEW',
                  youtubeStatus = 'NOT_FOUND',
                  lastError = 'YouTube API could not find video by youtubeVideoId',
                  lastCheckedAt = ?
              WHERE id = ?
            `).run(Date.now(), row.id);
            continue;
          }

          const privacy = video.status?.privacyStatus || null;
          const publishAt = video.status?.publishAt || null;
          const processing = video.processingDetails?.processingStatus || null;
          const publishedAt = video.snippet?.publishedAt || null;

          if (publishedAt && privacy === 'public') {
            db.prepare(`
              UPDATE manifests
              SET status = 'PUBLISHED',
                  youtubeStatus = 'PUBLISHED',
                  processingStatus = ?,
                  publishedAt = ?,
                  youtubeUrl = COALESCE(youtubeUrl, ?),
                  uploadProgress = 100,
                  lastCheckedAt = ?,
                  lastError = NULL
              WHERE id = ?
            `).run(processing || 'succeeded', Date.parse(publishedAt), `https://www.youtube.com/watch?v=${row.youtubeVideoId}`, Date.now(), row.id);
            continue;
          }

          if (privacy === 'private' && publishAt) {
            db.prepare(`
              UPDATE manifests
              SET status = 'SCHEDULED',
                  youtubeStatus = 'SCHEDULED',
                  processingStatus = ?,
                  scheduledAtUtc = COALESCE(scheduledAtUtc, ?),
                  youtubeUrl = COALESCE(youtubeUrl, ?),
                  uploadProgress = 100,
                  lastCheckedAt = ?,
                  lastError = NULL
              WHERE id = ?
            `).run(processing || 'scheduled', publishAt, `https://www.youtube.com/watch?v=${row.youtubeVideoId}`, Date.now(), row.id);
            continue;
          }

          db.prepare(`
            UPDATE manifests
            SET status = 'PUBLISH_VERIFYING',
                youtubeStatus = COALESCE(?, youtubeStatus, 'PROCESSING'),
                processingStatus = COALESCE(?, processingStatus, 'PROCESSING'),
                youtubeUrl = COALESCE(youtubeUrl, ?),
                lastCheckedAt = ?,
                lastError = NULL
            WHERE id = ?
          `).run(privacy ? privacy.toUpperCase() : null, processing, `https://www.youtube.com/watch?v=${row.youtubeVideoId}`, Date.now(), row.id);
        }
      }
    } catch (error: any) {
      SysLogService.error(`[YouTubeSync] Tick fault: ${error.message}`);
    }
  }
}
