import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';
import { GeminiGenAdapter } from '../matrix/generators/GeminiGenAdapter';
import { GoogleFlowAdapter } from '../matrix/generators/GoogleFlowAdapter';
import { XiaoYunQueAdapter } from '../matrix/generators/XiaoYunQueAdapter';

export class VideoGenerationService {
  public static async generateVideo(manifestId: string, prompt: string, preferredPlatform: string = 'GeminiGen'): Promise<string> {
    SysLogService.info(`[VideoGen] Routing manifest ${manifestId} to Ghost Engine: ${preferredPlatform}...`);

    let channelId = 'KAREN_AI';
    try {
      const db = DatabaseService.getInstance();
      const row = db.prepare('SELECT channelId FROM manifests WHERE id = ?').get(manifestId) as any;
      if (row?.channelId) channelId = row.channelId;
    } catch {
      SysLogService.warn(`[VideoGen] Could not determine channelId for manifest ${manifestId}, using default.`);
    }

    let generator: any;
    switch (preferredPlatform.toLowerCase()) {
      case 'googleflow':
        generator = new GoogleFlowAdapter(channelId);
        break;
      case 'xiaoyunque':
        generator = new XiaoYunQueAdapter(channelId);
        break;
      case 'geminigen':
      default:
        generator = new GeminiGenAdapter(channelId);
        break;
    }

    try {
      const localVideoPath = await generator.generate(manifestId, prompt);
      if (!localVideoPath) throw new Error('Generator returned null/empty path.');
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET status = 'GENERATED_ASSET',
            processingStatus = 'ASSET_READY',
            localVideoPath = ?,
            videoPath = ?,
            lastError = NULL
        WHERE id = ?
      `).run(localVideoPath, localVideoPath, manifestId);
      SysLogService.info(`[VideoGen] Ghost Engine synthesis successful. Lifecycle advanced to GENERATED_ASSET.`);
      return localVideoPath;
    } catch (error: any) {
      SysLogService.error(`[VideoGen] Ghost Engine crashed for ${manifestId}: ${error.message}`);
      throw error;
    }
  }
}
