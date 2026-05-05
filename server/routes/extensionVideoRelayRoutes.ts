import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseService } from '../services/databaseService';
import { SysLogService } from '../services/sysLogService';
import { VideoAssetQualityService } from '../services/VideoAssetQualityService';

const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const VIDEO_MIME_EXTENSIONS: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/octet-stream': 'mp4',
};

export interface ExtensionVideoPayload {
  manifestId?: string;
  source?: string;
  sourceUrl?: string;
  mimeType?: string;
  base64?: string;
  createdAt?: string;
}

export function registerExtensionVideoRelayRoutes(app: Express): void {
  app.post('/api/extension/video-result', (req: Request, res: Response) => {
    try {
      const payload = req.body as ExtensionVideoPayload;
      const { buffer, mimeType, manifestId } = decodeExtensionVideoPayload(payload);
      const localVideoPath = writeExtensionVideo(buffer, mimeType, manifestId);
      updateManifestVideoPath(manifestId, localVideoPath);

      SysLogService.info(`[ExtensionRelay] Stored video result for ${manifestId}: ${localVideoPath}`);
      res.json({ status: 'success', localVideoPath });
    } catch (error: any) {
      SysLogService.error(`[ExtensionRelay] Video result rejected: ${error.message}`);
      res.status(400).json({ status: 'error', error: error.message });
    }
  });
}

export function decodeExtensionVideoPayload(payload: ExtensionVideoPayload): {
  buffer: Buffer;
  mimeType: string;
  manifestId: string;
} {
  const manifestId = sanitizeManifestId(payload.manifestId || 'extension-video');
  const mimeType = String(payload.mimeType || 'video/mp4').split(';')[0].toLowerCase();
  if (!VIDEO_MIME_EXTENSIONS[mimeType]) {
    throw new Error(`Unsupported video MIME type: ${mimeType}`);
  }

  if (!payload.base64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(payload.base64)) {
    throw new Error('Invalid or missing Base64 video payload.');
  }

  const buffer = Buffer.from(payload.base64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Decoded video payload is empty.');
  }
  if (buffer.length > MAX_VIDEO_BYTES) {
    throw new Error(`Decoded video payload exceeds ${MAX_VIDEO_BYTES} bytes.`);
  }

  return { buffer, mimeType, manifestId };
}

export function writeExtensionVideo(buffer: Buffer, mimeType: string, manifestId: string): string {
  const outputDir = path.join(process.cwd(), 'workspace', 'videos');
  fs.mkdirSync(outputDir, { recursive: true });

  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
  const extension = VIDEO_MIME_EXTENSIONS[mimeType] || 'mp4';
  const filePath = path.join(outputDir, `extension_${sanitizeManifestId(manifestId)}_${hash}.${extension}`);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function updateManifestVideoPath(manifestId: string, localVideoPath: string): void {
  const quality = VideoAssetQualityService.assertUploadable(localVideoPath);
  try {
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
          lastError = NULL
      WHERE id = ?
    `).run(localVideoPath, localVideoPath, quality.status, JSON.stringify(quality), quality.sha256, manifestId);
  } catch (error: any) {
    SysLogService.warn(`[ExtensionRelay] Manifest update skipped for ${manifestId}: ${error.message}`);
  }
}

function sanitizeManifestId(value: string): string {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'extension-video';
}
