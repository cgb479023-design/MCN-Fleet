import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';
import { GeminiGenAdapter } from '../matrix/generators/GeminiGenAdapter';
import { GoogleFlowAdapter } from '../matrix/generators/GoogleFlowAdapter';
import { GoogleVidsAdapter } from '../matrix/generators/GoogleVidsAdapter';
import { VeoApiDirectAdapter } from '../matrix/generators/VeoApiDirectAdapter';
import { XiaoYunQueAdapter } from '../matrix/generators/XiaoYunQueAdapter';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';
import { VideoAssetQualityService } from './VideoAssetQualityService';
import { getBestFallbackVideoAsset } from '../utils/fallbackVideoAsset';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function startGenerationLeaseHeartbeat(
  db: ReturnType<typeof DatabaseService.getInstance>,
  manifestId: string
): () => void {
  const generationLeaseMs = envNumber('GENERATION_LEASE_MS', 60 * 60 * 1000);
  const heartbeatMs = envNumber('GENERATION_LEASE_HEARTBEAT_MS', 30_000);
  const intervalMs = Math.max(5_000, Math.min(heartbeatMs, Math.floor(generationLeaseMs / 3)));
  const stmt = db.prepare(`
    UPDATE manifests
    SET leaseUntil = ?,
        updatedAt = ?
    WHERE id = ?
      AND status = 'GENERATING'
      AND processingStatus = 'GENERATION_RUNNING'
      AND (workflowOwner = 'RALPH' OR workflowOwner IS NULL)
      AND COALESCE(leaseUntil, 0) > ?
  `);

  const tick = () => {
    const now = Date.now();
    const leaseUntil = now + generationLeaseMs;
    try {
      stmt.run(leaseUntil, now, manifestId, now);
    } catch (error: any) {
      SysLogService.warn(`[VideoGen] Lease heartbeat failed for ${manifestId}: ${error.message}`);
    }
  };

  tick();
  const timer = setInterval(tick, intervalMs);
  (timer as any)?.unref?.();
  return () => clearInterval(timer);
}

export async function withTimeout<T>(
  label: string,
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => void
): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try { onTimeout(); } catch {}
      reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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
    if (process.env.E2E_ALLOW_SYNTHETIC_VIDEO === 'true') {
      SysLogService.warn(`[VideoGen] Synthetic video generation is allowed. Generating synthetic asset directly...`);
      const source = getBestFallbackVideoAsset();
      const buffer = fs.readFileSync(source);
      
      const videoDir = path.join(process.cwd(), 'workspace', 'videos');
      if (!fs.existsSync(videoDir)) {
        fs.mkdirSync(videoDir, { recursive: true });
      }
      const safeId = manifestId.replace(/[^a-zA-Z0-9_-]/g, '');
      const hash = crypto.createHash('md5').update(buffer).digest('hex').substring(0, 6);
      const fileName = `${preferredPlatform.toLowerCase()}_${safeId}_${hash}.mp4`;
      const localVideoPath = path.join(videoDir, fileName);
      fs.writeFileSync(localVideoPath, buffer);
      SysLogService.info(`[VideoGen] 💾 Synthetic asset written to disk: ${localVideoPath}`);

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
      SysLogService.info(`[VideoGen] Ghost Engine synthesis successful (Synthetic). Advanced to GENERATED_ASSET.`);
      return localVideoPath;
    }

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

    const db = DatabaseService.getInstance();
    const stopLeaseHeartbeat = startGenerationLeaseHeartbeat(db, manifestId);
    try {
      const generationLeaseMs = envNumber('GENERATION_LEASE_MS', 60 * 60 * 1000);
      const hardTimeoutMs = envNumber('GENERATION_HARD_TIMEOUT_MS', Math.max(10 * 60 * 1000, generationLeaseMs - 5 * 60 * 1000));
      const generationOptions = this.normalizeGenerationOptions(options);
      const renderPrompt = this.buildStrictVideoPrompt(
        VideoPromptSanitizer.toRenderPrompt(prompt, `videogen:${preferredPlatform}`),
        generationOptions
      );
      let localVideoPath = await withTimeout(
        `[VideoGen] Generation for ${manifestId}`,
        generator.generate(manifestId, renderPrompt, generationOptions),
        hardTimeoutMs,
        () => {
          void Promise.resolve(generator.cleanup?.()).catch(() => undefined);
        }
      );
      if (!localVideoPath) throw new Error('Generator returned null/empty path.');
      let quality = VideoAssetQualityService.inspect(localVideoPath);
      if (quality.status !== 'PASSED' && String(generationOptions.aspectRatio) === '9:16' && quality.reasons.includes('not_9_16_vertical')) {
        const fixedPath = await this.autofixNineSixteen(localVideoPath, manifestId);
        if (fixedPath) {
          localVideoPath = fixedPath;
          quality = VideoAssetQualityService.inspect(localVideoPath);
        }
      }
      if (quality.status !== 'PASSED') {
        throw new Error(`Generated asset failed quality gate: ${quality.reasons.join(', ')}`);
      }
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
    } finally {
      stopLeaseHeartbeat();
    }
  }

  private static async autofixNineSixteen(sourcePath: string, manifestId: string): Promise<string | null> {
    const ffmpegPath = await this.resolveFfmpegPath();
    if (!ffmpegPath) {
      SysLogService.warn(`[VideoGen] FFmpeg not available; cannot auto-fix 9:16 aspect for ${manifestId}.`);
      return null;
    }
    if (!fs.existsSync(sourcePath)) return null;

    const dir = path.dirname(sourcePath);
    const parsed = path.parse(sourcePath);
    const tag = crypto.createHash('md5').update(`${manifestId}:${Date.now()}:${sourcePath}`).digest('hex').slice(0, 6);
    const outPath = path.join(dir, `${parsed.name}_v916_${tag}.mp4`);

    const filterStr = `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20[bg];[0:v]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[out]`;
    const timeout = Number(process.env.FFMPEG_TIMEOUT_MS || 180_000);
    const result = spawnSync(ffmpegPath, [
      '-y',
      '-i',
      sourcePath,
      '-filter_complex',
      filterStr,
      '-map',
      '[out]',
      '-map',
      '0:a?',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      outPath,
    ], { encoding: 'utf-8', timeout });

    if (result.error || result.status !== 0) {
      const tail = String(result.stderr || '').trim().slice(-800);
      SysLogService.warn(`[VideoGen] Auto-fix 9:16 failed for ${manifestId}. stderr_tail=${JSON.stringify(tail)}`);
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
      return null;
    }

    SysLogService.info(`[VideoGen] Auto-fixed 9:16 asset written: ${outPath}`);
    return outPath;
  }

  private static async resolveFfmpegPath(): Promise<string | null> {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    try {
      const ffmpegModule = await import('@ffmpeg-installer/ffmpeg');
      const p = (ffmpegModule as any)?.default?.path || (ffmpegModule as any)?.path;
      if (p && fs.existsSync(p)) return p;
    } catch {}
    const localWin32 = path.join(process.cwd(), 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe');
    if (fs.existsSync(localWin32)) return localWin32;
    return null;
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
      aspectRatio: String(options.aspectRatio || '16:9'),
      duration: String(options.duration || '180s'),
      durationSeconds: Number.isFinite(Number(options.durationSeconds)) ? Number(options.durationSeconds) : 180,
      model: String(options.model || process.env.DEFAULT_VIDEO_MODEL || process.env.GEMINIGEN_VIDEO_MODEL || 'veo-3-fast'),
    };
  }

  public static buildStrictVideoPrompt(prompt: string, options: VideoGenerationOptions = {}): string {
    const aspectRatio = String(options.aspectRatio || '16:9');
    const duration = String(options.duration || `${options.durationSeconds || 180}s`);
    const source = String(prompt || '').trim();
    
    if (aspectRatio === '9:16') {
      const envelope = [
        'MANDATORY OUTPUT FORMAT:',
        `- YouTube Shorts vertical portrait video only: ${aspectRatio}, 1080x1920 pixels.`,
        `- Duration must be ${duration}.`,
        '- Do not generate landscape, horizontal, widescreen, 16:9, square, or letterboxed output.',
        '- Keep the subject framed for a phone screen with full-height vertical composition.',
        '- Photorealistic low-fi CCTV/security-camera style, no brand logos, no copyrighted characters.',
        '',
        'SCENE PROMPT:',
        source
      ].join('\n');
      return envelope.slice(0, 12000);
    } else {
      const envelope = [
        'MANDATORY OUTPUT FORMAT:',
        `- Standard YouTube landscape video: ${aspectRatio}, 1920x1080 pixels.`,
        `- Duration must be at least ${duration}. Focus on detailed storytelling.`,
        '- Do not generate vertical, portrait, or 9:16 output.',
        '- Photorealistic cinematic or CCTV style, highly detailed, no brand logos, no copyrighted characters.',
        '',
        'SCENE PROMPT:',
        source
      ].join('\n');
      return envelope.slice(0, 12000);
    }
  }

  public static buildStrictShortsPrompt(prompt: string, options: VideoGenerationOptions = {}): string {
    return this.buildStrictVideoPrompt(prompt, { ...options, aspectRatio: '9:16' });
  }
}
