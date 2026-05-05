import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';
import { GeminiGenAdapter } from '../matrix/generators/GeminiGenAdapter';
import { GoogleFlowAdapter } from '../matrix/generators/GoogleFlowAdapter';
import { GoogleVidsAdapter } from '../matrix/generators/GoogleVidsAdapter';
import { VeoApiDirectAdapter } from '../matrix/generators/VeoApiDirectAdapter';
import { XiaoYunQueAdapter } from '../matrix/generators/XiaoYunQueAdapter';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';
import { VideoAssetQualityService } from './VideoAssetQualityService';

export interface VideoGenerationOptions {
  aspectRatio?: string;
  duration?: string;
  durationSeconds?: number;
  model?: string;
  recoverOnly?: boolean;
  [key: string]: unknown;
}

export class VideoGenerationService {
  public static async generateVideo(manifestId: string, prompt: string, preferredPlatform: string = 'GeminiGen', options: VideoGenerationOptions = {}): Promise<string> {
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
    switch (this.normalizePlatform(preferredPlatform)) {
      case 'googleflow':
        generator = new GoogleFlowAdapter(channelId);
        break;
      case 'googlevids':
        generator = new GoogleVidsAdapter(channelId);
        break;
      case 'veoapidirect':
        generator = new VeoApiDirectAdapter(channelId);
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
      const generationOptions = this.normalizeGenerationOptions(options);
      const renderPrompt = this.buildStrictShortsPrompt(
        VideoPromptSanitizer.toRenderPrompt(prompt, `videogen:${preferredPlatform}`),
        generationOptions
      );
      const localVideoPath = await generator.generate(manifestId, renderPrompt, generationOptions);
      if (!localVideoPath) throw new Error('Generator returned null/empty path.');
      const quality = VideoAssetQualityService.assertUploadable(localVideoPath);
      const db = DatabaseService.getInstance();
      db.prepare(`
        UPDATE manifests
        SET status = 'GENERATED_ASSET',
            processingStatus = 'ASSET_READY',
            localVideoPath = ?,
            videoPath = ?,
            assetQualityStatus = ?,
            assetQualityJson = ?,
            assetHash = ?,
            lastError = NULL,
            errorCategory = NULL,
            nextRetryAt = NULL,
            retryCount = 0,
            leaseUntil = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(localVideoPath, localVideoPath, quality.status, JSON.stringify(quality), quality.sha256, Date.now(), manifestId);
      SysLogService.info(`[VideoGen] Ghost Engine synthesis successful. Lifecycle advanced to GENERATED_ASSET.`);
      return localVideoPath;
    } catch (error: any) {
      SysLogService.error(`[VideoGen] Ghost Engine crashed for ${manifestId}: ${error.message}`);
      throw error;
    }
  }

  private static normalizePlatform(platform: string): 'geminigen' | 'googleflow' | 'googlevids' | 'veoapidirect' | 'xiaoyunque' {
    const key = String(platform || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['googleflow', 'flow'].includes(key)) return 'googleflow';
    if (['googlevids', 'vids'].includes(key)) return 'googlevids';
    if (['veoapidirect', 'veodirect', 'veoapi', 'veo'].includes(key)) return 'veoapidirect';
    if (['xiaoyunque', 'seedance', 'seedance20', 'jimeng'].includes(key)) return 'xiaoyunque';
    return 'geminigen';
  }

  private static normalizeGenerationOptions(options: VideoGenerationOptions): VideoGenerationOptions {
    return {
      ...options,
      aspectRatio: String(options.aspectRatio || '9:16'),
      duration: String(options.duration || '8s'),
      durationSeconds: Number.isFinite(Number(options.durationSeconds)) ? Number(options.durationSeconds) : 8,
      model: String(options.model || process.env.DEFAULT_VIDEO_MODEL || process.env.GEMINIGEN_VIDEO_MODEL || 'veo-3-fast'),
    };
  }

  public static buildStrictShortsPrompt(prompt: string, options: VideoGenerationOptions = {}): string {
    const aspectRatio = String(options.aspectRatio || '9:16');
    const duration = String(options.duration || `${options.durationSeconds || 8}s`);
    const source = String(prompt || '').trim();
    const envelope = [
      'MANDATORY OUTPUT FORMAT:',
      `- YouTube Shorts vertical portrait video only: ${aspectRatio}, 1080x1920 pixels.`,
      `- Duration must be ${duration}; acceptable strict window is 8 to 10 seconds.`,
      '- Do not generate landscape, horizontal, widescreen, 16:9, square, or letterboxed output.',
      '- Keep the subject framed for a phone screen with full-height vertical composition.',
      '- Photorealistic low-fi CCTV/security-camera style, no brand logos, no copyrighted characters.',
      '',
      'SCENE PROMPT:',
      source
    ].join('\n');

    return envelope.slice(0, 12000);
  }
}
