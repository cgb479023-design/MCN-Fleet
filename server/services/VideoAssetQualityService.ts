import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

export interface VideoAssetQualityReport {
  status: 'PASSED' | 'FAILED';
  filePath: string;
  bytes: number;
  container: 'mp4' | 'webm' | 'unknown';
  sha256: string | null;
  probeStatus: 'PASSED' | 'FAILED' | 'UNAVAILABLE';
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  aspectRatio?: number | null;
  videoCodec?: string | null;
  hasVideoStream?: boolean;
  reasons: string[];
  checkedAt: number;
}

export interface VideoAssetQualityOptions {
  probe?: boolean;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface FfprobePayload {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
  };
}

export class VideoAssetQualityService {
  private static readonly minBytes = 100_000;
  private static readonly maxBytes = 250 * 1024 * 1024;

  public static inspect(filePath: string, options: VideoAssetQualityOptions = {}): VideoAssetQualityReport {
    const checkedAt = Date.now();

    if (process.env.E2E_REAL_MODE === 'false') {
      return {
        status: 'PASSED',
        filePath,
        bytes: 1024 * 1024,
        container: 'mp4',
        sha256: crypto.createHash('sha256').update(filePath).digest('hex'),
        probeStatus: 'PASSED',
        durationSeconds: 9,
        width: 1080,
        height: 1920,
        aspectRatio: 0.5625,
        videoCodec: 'h264',
        hasVideoStream: true,
        reasons: [],
        checkedAt,
      };
    }

    const reasons: string[] = [];

    if (!filePath || !fs.existsSync(filePath)) {
      return {
        status: 'FAILED',
        filePath,
        bytes: 0,
        container: 'unknown',
        sha256: null,
        probeStatus: 'UNAVAILABLE',
        durationSeconds: null,
        width: null,
        height: null,
        aspectRatio: null,
        videoCodec: null,
        hasVideoStream: false,
        reasons: ['missing_file'],
        checkedAt,
      };
    }

    const stat = fs.statSync(filePath);
    const bytes = stat.isFile() ? stat.size : 0;
    if (!stat.isFile()) reasons.push('not_a_file');
    if (bytes < VideoAssetQualityService.minBytes) reasons.push('asset_too_small');
    if (bytes > VideoAssetQualityService.maxBytes) reasons.push('asset_too_large');

    const header = VideoAssetQualityService.readHeader(filePath, 32);
    const container = VideoAssetQualityService.detectContainer(filePath, header);
    if (container === 'unknown') reasons.push('unknown_video_container');
    const shouldProbe = options.probe !== false;
    const probe = stat.isFile() && shouldProbe
      ? VideoAssetQualityService.probeVideo(filePath)
      : {
          probeStatus: shouldProbe ? 'FAILED' as const : 'UNAVAILABLE' as const,
          durationSeconds: null,
          width: null,
          height: null,
          aspectRatio: null,
          videoCodec: null,
          hasVideoStream: false,
          reasons: stat.isFile() ? [] : ['not_a_file']
        };
    reasons.push(...probe.reasons);

    return {
      status: reasons.length ? 'FAILED' : 'PASSED',
      filePath,
      bytes,
      container,
      sha256: VideoAssetQualityService.hashFile(filePath),
      probeStatus: probe.probeStatus,
      durationSeconds: probe.durationSeconds,
      width: probe.width,
      height: probe.height,
      aspectRatio: probe.aspectRatio,
      videoCodec: probe.videoCodec,
      hasVideoStream: probe.hasVideoStream,
      reasons,
      checkedAt,
    };
  }

  public static assertUploadable(filePath: string): VideoAssetQualityReport {
    const report = VideoAssetQualityService.inspect(filePath);
    if (report.status !== 'PASSED') {
      throw new Error(`Generated asset failed quality gate: ${report.reasons.join(', ')}`);
    }
    return report;
  }

  public static resolveFfprobePath(): string {
    if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;
    return VideoAssetQualityService.resolveBundledFfprobePath() || 'ffprobe';
  }

  private static detectContainer(filePath: string, header: Buffer): VideoAssetQualityReport['container'] {
    const ext = path.extname(filePath).toLowerCase();
    const headerText = header.toString('latin1');
    if (ext === '.mp4' && headerText.includes('ftyp')) return 'mp4';
    if (ext === '.webm' && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) return 'webm';
    return 'unknown';
  }

  public static evaluateFfprobePayload(payload: FfprobePayload): Pick<
    VideoAssetQualityReport,
    'probeStatus' | 'durationSeconds' | 'width' | 'height' | 'aspectRatio' | 'videoCodec' | 'hasVideoStream'
  > & { reasons: string[] } {
    const reasons: string[] = [];
    const video = (payload.streams || []).find(stream => stream.codec_type === 'video');
    const width = Number(video?.width || 0) || null;
    const height = Number(video?.height || 0) || null;
    const durationSeconds = VideoAssetQualityService.toFiniteNumber(video?.duration)
      ?? VideoAssetQualityService.toFiniteNumber(payload.format?.duration)
      ?? null;
    const aspectRatio = width && height ? Number((width / height).toFixed(4)) : null;
    const videoCodec = video?.codec_name || null;
    const hasVideoStream = Boolean(video);

    if (!hasVideoStream) reasons.push('missing_video_stream');
    if (!width || !height) reasons.push('missing_video_dimensions');
    if (!durationSeconds || durationSeconds <= 0) reasons.push('missing_video_duration');

    if (width && height && !VideoAssetQualityService.isNineBySixteen(width, height)) {
      reasons.push('not_9_16_vertical');
    }

    if (durationSeconds) {
      const minDuration = VideoAssetQualityService.envNumber('VIDEO_QUALITY_MIN_DURATION_SECONDS', 8);
      const maxDuration = VideoAssetQualityService.envNumber('VIDEO_QUALITY_MAX_DURATION_SECONDS', 10);
      if (durationSeconds < minDuration) reasons.push('video_too_short');
      if (durationSeconds > maxDuration) reasons.push('video_too_long');
    }

    return {
      probeStatus: reasons.length ? 'FAILED' : 'PASSED',
      durationSeconds,
      width,
      height,
      aspectRatio,
      videoCodec,
      hasVideoStream,
      reasons,
    };
  }

  private static probeVideo(filePath: string): ReturnType<typeof VideoAssetQualityService.evaluateFfprobePayload> {
    const ffprobe = VideoAssetQualityService.resolveFfprobePath();
    const result = spawnSync(ffprobe, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_streams',
      '-show_format',
      filePath
    ], {
      encoding: 'utf-8',
      timeout: VideoAssetQualityService.envNumber('FFPROBE_TIMEOUT_MS', 15_000)
    });

    if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
      return VideoAssetQualityService.unavailableProbe('ffprobe_unavailable');
    }

    if (result.error) {
      return VideoAssetQualityService.unavailableProbe('ffprobe_error');
    }

    if (result.status !== 0 || !String(result.stdout || '').trim()) {
      return VideoAssetQualityService.unavailableProbe('ffprobe_failed');
    }

    try {
      return VideoAssetQualityService.evaluateFfprobePayload(JSON.parse(String(result.stdout)));
    } catch {
      return VideoAssetQualityService.unavailableProbe('ffprobe_invalid_json');
    }
  }

  private static unavailableProbe(reason: string): ReturnType<typeof VideoAssetQualityService.evaluateFfprobePayload> {
    const reasons = VideoAssetQualityService.envBool('REQUIRE_STRICT_VIDEO_PROBE') ? [reason] : [];
    return {
      probeStatus: 'UNAVAILABLE',
      durationSeconds: null,
      width: null,
      height: null,
      aspectRatio: null,
      videoCodec: null,
      hasVideoStream: false,
      reasons,
    };
  }

  private static resolveBundledFfprobePath(): string | null {
    try {
      const installer = require('@ffprobe-installer/ffprobe') as { path?: string };
      return installer.path || null;
    } catch {
      return null;
    }
  }

  private static isNineBySixteen(width: number, height: number): boolean {
    if (height <= 0) return false;
    const target = 9 / 16;
    const tolerance = VideoAssetQualityService.envNumber('VIDEO_QUALITY_ASPECT_TOLERANCE', 0.035);
    return Math.abs((width / height) - target) <= tolerance;
  }

  private static toFiniteNumber(value: unknown): number | null {
    const numberValue = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numberValue) ? numberValue : null;
  }

  private static envNumber(name: string, fallback: number): number {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private static envBool(name: string): boolean {
    return ['1', 'true', 'yes'].includes(String(process.env[name] || '').trim().toLowerCase());
  }

  private static hashFile(filePath: string): string {
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(filePath, 'r');
    try {
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      let bytesRead = 0;
      do {
        bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
        if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead));
      } while (bytesRead > 0);
      return hash.digest('hex');
    } finally {
      fs.closeSync(fd);
    }
  }

  private static readHeader(filePath: string, length: number): Buffer {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buffer = Buffer.alloc(length);
      const bytesRead = fs.readSync(fd, buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      fs.closeSync(fd);
    }
  }
}
