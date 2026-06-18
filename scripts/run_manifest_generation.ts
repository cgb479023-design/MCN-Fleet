import fs from 'fs';
import path from 'path';
import { DatabaseService } from '../server/services/databaseService';
import { VideoGenerationService } from '../server/services/VideoGenerationService';
import { VideoAssetQualityService } from '../server/services/VideoAssetQualityService';

type ManifestRow = {
  id: string;
  channelId: string | null;
  videoPrompt: string | null;
  description: string | null;
  preferredPlatform: string | null;
};

type Report = {
  manifestId: string;
  startedAt: string;
  finishedAt?: string;
  status: 'PASSED' | 'FAILED';
  stage: string;
  localVideoPath?: string;
  assetBytes?: number;
  error?: string;
  transitions: Array<{ at: string; stage: string; state: Record<string, unknown> }>;
};

const reportDir = path.join(process.cwd(), '.runtime', 'manifest-generation');

function argValue(name: string): string | undefined {
  const exact = `--${name}`;
  const prefixed = `${exact}=`;
  const index = process.argv.indexOf(exact);
  if (index >= 0) return process.argv[index + 1];
  const pair = process.argv.find(arg => arg.startsWith(prefixed));
  return pair ? pair.slice(prefixed.length) : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeStamp(): string {
  return nowIso().replace(/[:.]/g, '-');
}

function push(report: Report, stage: string, state: Record<string, unknown>): void {
  report.stage = stage;
  report.transitions.push({ at: nowIso(), stage, state });
  console.log(JSON.stringify({ event: 'manifest_generation.transition', stage, ...state }));
}

function writeReport(report: Report): string {
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `manifest_generation_${report.manifestId}_${safeStamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2), 'utf8');
  return file;
}

function requireManifest(manifestId: string): ManifestRow {
  const db = DatabaseService.getInstance();
  const row = db.prepare(`
    SELECT id, channelId, videoPrompt, description, preferredPlatform
    FROM manifests
    WHERE id = ?
  `).get(manifestId) as ManifestRow | undefined;
  if (!row) throw new Error(`Manifest not found: ${manifestId}`);
  return row;
}

async function main(): Promise<void> {
  const manifestId = argValue('manifest') || process.argv.slice(2).find(arg => !arg.startsWith('-'));
  if (!manifestId) throw new Error('Usage: npx tsx scripts/run_manifest_generation.ts --manifest <MANIFEST_ID> [--platform geminigen] [--recover-only]');

  const report: Report = {
    manifestId,
    startedAt: nowIso(),
    status: 'FAILED',
    stage: 'PREPARE',
    transitions: []
  };

  try {
    const row = requireManifest(manifestId);
    const platform = argValue('platform') || row.preferredPlatform || process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen';
    const prompt = row.videoPrompt || row.description || '';
    if (!prompt.trim()) throw new Error(`Manifest ${manifestId} has no videoPrompt or description.`);

    push(report, 'GENERATION_STARTED', {
      manifestId,
      channelId: row.channelId || 'KAREN_AI',
      platform,
      recoverOnly: hasFlag('recover-only')
    });

    const localVideoPath = await VideoGenerationService.generateVideo(manifestId, prompt, platform, {
      aspectRatio: '9:16',
      duration: '8s',
      recoverOnly: hasFlag('recover-only')
    });
    const quality = VideoAssetQualityService.assertUploadable(localVideoPath);
    report.localVideoPath = path.resolve(localVideoPath);
    report.assetBytes = quality.bytes;

    push(report, 'ASSET_READY', {
      localVideoPath: report.localVideoPath,
      assetBytes: report.assetBytes,
      assetQualityStatus: quality.status,
      assetHash: quality.sha256
    });

    report.status = 'PASSED';
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    report.error = message;
    push(report, 'FAILED', { error: message });
    throw error;
  } finally {
    report.finishedAt = nowIso();
    const reportPath = writeReport(report);
    console.log(JSON.stringify({ event: 'manifest_generation.report', reportPath, status: report.status }));
  }
}

main().catch(error => {
  console.error(`[MANIFEST-GENERATION] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
