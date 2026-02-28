import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';
import { GeminiGenAdapter } from '../matrix/generators/GeminiGenAdapter';
import { GoogleFlowAdapter } from '../matrix/generators/GoogleFlowAdapter';
import { XiaoYunQueAdapter } from '../matrix/generators/XiaoYunQueAdapter';

export class VideoGenerationService {
    /**
     * Orchestrates video generation across different AI platforms via Ghost Engines.
     * Selects platform sequentially or based on config to prevent rate limits.
     */
    public static async generateVideo(manifestId: string, prompt: string, preferredPlatform: string = 'GeminiGen'): Promise<string> {
        SysLogService.info(`[VideoGen] Routing manifest ${manifestId} to Ghost Engine: ${preferredPlatform}...`);

        // We extract the channelId from the manifest to align the browser contexts
        let channelId = 'KAREN_AI';
        try {
            const db = DatabaseService.getInstance();
            const row = db.prepare('SELECT channelId FROM manifests WHERE id = ?').get(manifestId) as any;
            if (row && row.channelId) channelId = row.channelId;
        } catch (e) {
            SysLogService.warn(`[VideoGen] Could not determine channelId for manifest ${manifestId}, using default.`);
        }

        let generator;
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
            const videoPath = await generator.generate(manifestId, prompt);

            if (videoPath) {
                const db = DatabaseService.getInstance();
                db.prepare('UPDATE manifests SET status = ?, videoPath = ? WHERE id = ?').run('GENERATED', videoPath, manifestId);
                SysLogService.info(`[VideoGen] Ghost Engine synthesis successful. Lifecycle advanced to GENERATED.`);
                return videoPath;
            } else {
                throw new Error("Generator returned null/empty path.");
            }
        } catch (error: any) {
            SysLogService.error(`[VideoGen] Ghost Engine crashed for ${manifestId}: ${error.message}`);
            throw error;
        }
    }
}
