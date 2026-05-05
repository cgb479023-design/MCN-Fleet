import fs from 'fs';
import path from 'path';
import { DatabaseService } from '../server/services/databaseService';
import { VideoGenerationService } from '../server/services/VideoGenerationService';
import { VideoAssetQualityService } from '../server/services/VideoAssetQualityService';

type Platform = 'geminigen' | 'googleflow';

interface CliArgs {
  platform: Platform;
  channelId: string;
  prompt: string;
  recoverOnly: boolean;
}

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'video-generation-live');

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  const getValue = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };

  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: npm run test:e2e:video-live -- --platform geminigen|googleflow [--channel KAREN_AI] [--prompt "..."]');
    console.log('Usage: npm run test:e2e:video-live -- geminigen "prompt text"');
    console.log('Usage: npm run test:e2e:video-live -- geminigen recover-only');
    process.exit(0);
  }

  const recoverOnly = args.includes('--recover-only') || args.some((arg) => /^recover-?only$/i.test(arg));
  const positional = args.filter((arg) => !arg.startsWith('--') && !/^recover-?only$/i.test(arg));
  const platform = String(getValue('--platform') || positional[0] || '').toLowerCase() as Platform;
  if (!['geminigen', 'googleflow'].includes(platform)) {
    throw new Error('Usage: npm run test:e2e:video-live -- --platform geminigen|googleflow [--channel KAREN_AI] [--prompt "..."]');
  }

  return {
    platform,
    channelId: getValue('--channel') || 'KAREN_AI',
    prompt: getValue('--prompt') || positional.slice(1).join(' ') || 'A clean 5 second vertical product-style test shot of a glowing glass cube on a desk, realistic lighting, no text, no watermark.',
    recoverOnly
  };
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeReport(platform: Platform, outcome: 'ready' | 'failed', report: Record<string, unknown>): string {
  const reportPath = path.join(ARTIFACT_DIR, `video_live_${platform}_${outcome}_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  return reportPath;
}

function createManifest(platform: Platform, channelId: string, prompt: string): string {
  const db = DatabaseService.getInstance();
  const manifestId = `E2E_VIDEO_${platform.toUpperCase()}_${Date.now()}`;
  const now = Date.now();

  db.prepare(`
    INSERT OR REPLACE INTO manifests (
      id, channelId, title, description, pinnedComment, videoPath, status,
      scheduledDate, scheduledTime, commentStatus, preferredPlatform, youtubeStatus,
      publishedAt, workflowOwner, timestamp, videoPrompt, processingStatus,
      uploadProgress, ownerCommentStatus, pinnedCommentStatus, ghostCommentStatus,
      retryCount, learningStatus, updatedAt
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    manifestId,
    channelId,
    `E2E ${platform} live generation probe`,
    'Strict-real video generation probe. Not intended for publishing.',
    '',
    null,
    'GENERATING',
    null,
    null,
    'SKIPPED',
    platform,
    'SKIPPED',
    null,
    'E2E_VIDEO_LIVE',
    now,
    prompt,
    'GENERATION_RUNNING',
    0,
    'SKIPPED',
    'SKIPPED',
    'SKIPPED',
    0,
    'SKIPPED',
    now
  );

  return manifestId;
}

function assertVideoFile(filePath: string): { bytes: number; absolutePath: string; container: string; sha256: string | null } {
  const absolutePath = path.resolve(filePath);
  const quality = VideoAssetQualityService.inspect(absolutePath);
  if (quality.status !== 'PASSED') {
    throw new Error(`Generated video failed uploadable quality gate: ${quality.reasons.join(', ')}`);
  }

  return { bytes: quality.bytes, absolutePath, container: quality.container, sha256: quality.sha256 };
}

function markManifestFailed(manifestId: string, error: unknown): void {
  const message = getErrorMessage(error);
  const db = DatabaseService.getInstance();
  db.prepare(`
    UPDATE manifests
    SET status = 'GENERATION_FAILED',
        processingStatus = 'GENERATION_FAILED',
        lastError = ?,
        updatedAt = ?
    WHERE id = ?
  `).run(message, Date.now(), manifestId);
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);
  const args = parseArgs();
  const manifestId = createManifest(args.platform, args.channelId, args.prompt);
  const startedAt = new Date().toISOString();

  console.log(`[VIDEO-LIVE] platform=${args.platform} manifest=${manifestId} recoverOnly=${args.recoverOnly}`);
  let file: { bytes: number; absolutePath: string };
  try {
    const localVideoPath = await VideoGenerationService.generateVideo(
      manifestId,
      args.prompt,
      args.platform,
      { recoverOnly: args.recoverOnly }
    );
    file = assertVideoFile(localVideoPath);
  } catch (error) {
    const message = getErrorMessage(error);
    let manifestUpdateError: string | undefined;
    try {
      markManifestFailed(manifestId, error);
    } catch (updateError) {
      manifestUpdateError = getErrorMessage(updateError);
    }

    const reportPath = writeReport(args.platform, 'failed', {
      platform: args.platform,
      channelId: args.channelId,
      manifestId,
      recoverOnly: args.recoverOnly,
      startedAt,
      completedAt: new Date().toISOString(),
      error: message,
      manifestUpdateError
    });
    console.error(`[VIDEO-LIVE] report=${reportPath}`);
    throw error;
  }

  const report = {
    platform: args.platform,
    channelId: args.channelId,
    manifestId,
    recoverOnly: args.recoverOnly,
    startedAt,
    completedAt: new Date().toISOString(),
    localVideoPath: file.absolutePath,
    bytes: file.bytes
  };

  const reportPath = writeReport(args.platform, 'ready', report);
  console.log(`[VIDEO-LIVE] READY ${file.absolutePath} bytes=${file.bytes}`);
  console.log(`[VIDEO-LIVE] report=${reportPath}`);
}

main().catch((error) => {
  console.error(`[VIDEO-LIVE] failed: ${error.message}`);
  process.exit(1);
});
