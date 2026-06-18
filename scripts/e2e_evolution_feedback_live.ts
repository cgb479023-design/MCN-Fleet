import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { ClosedLoopEvolutionService } from '../server/services/ClosedLoopEvolutionService';
import { DatabaseService } from '../server/services/databaseService';
import { VideoGenerationService } from '../server/services/VideoGenerationService';

type Stage =
  | 'PREPARE'
  | 'EVOLUTION_CREATED'
  | 'MANIFEST_VALIDATED'
  | 'ASSET_GENERATED'
  | 'PUBLISH_COMPLETED'
  | 'FAILED';

interface Args {
  channelId: string;
  platform: string;
  collectSense: boolean;
  realDecide: boolean;
  generate: boolean;
  publish: boolean;
  recoverOnly: boolean;
}

interface Report {
  startedAt: string;
  finishedAt?: string;
  stage: Stage;
  status: 'PASSED' | 'FAILED';
  channelId: string;
  platform: string;
  runId?: string;
  manifestId?: string | null;
  sourceGeneId?: string | null;
  assetPath?: string;
  assetBytes?: number;
  youtubeUrl?: string | null;
  youtubeVideoId?: string | null;
  learningStatus?: string | null;
  geneFitnessStatus?: string | null;
  error?: string;
  transitions: Array<{ at: string; stage: Stage; state: Record<string, unknown> }>;
}

const reportDir = path.join(process.cwd(), '.runtime', 'evolution-feedback-live');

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

function boolEnv(name: string): boolean {
  return ['1', 'true', 'yes'].includes(String(process.env[name] || '').trim().toLowerCase());
}

function parseArgs(): Args {
  if (hasFlag('help') || hasFlag('h')) {
    console.log([
      'Usage:',
      '  npm run test:e2e:evolution-feedback',
      '  npm run test:e2e:evolution-feedback -- --generate',
      '  npm run test:e2e:evolution-feedback -- --generate --publish',
      '',
      'Flags:',
      '  --channel KAREN_AI        Channel id, default KAREN_AI',
      '  --platform geminigen      Generation platform, default geminigen',
      '  --collect-sense           Use real Ask Studio collection instead of deterministic sense fixtures',
      '  --real-decide             Use AIProviderFactory for DECIDE instead of deterministic rawPlan',
      '  --generate                Generate a real video asset',
      '  --publish                 Upload/publish/comment/learn after generation',
      '  --recover-only            Pass recoverOnly to the video adapter'
    ].join('\n'));
    process.exit(0);
  }

  const publish = hasFlag('publish') || boolEnv('E2E_EVOLUTION_PUBLISH');
  return {
    channelId: argValue('channel') || 'KAREN_AI',
    platform: argValue('platform') || process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen',
    collectSense: hasFlag('collect-sense') || boolEnv('E2E_EVOLUTION_COLLECT_SENSE'),
    realDecide: hasFlag('real-decide') || boolEnv('E2E_EVOLUTION_REAL_DECIDE'),
    generate: hasFlag('generate') || publish || boolEnv('E2E_EVOLUTION_GENERATE'),
    publish,
    recoverOnly: hasFlag('recover-only') || boolEnv('E2E_EVOLUTION_RECOVER_ONLY')
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeStamp(): string {
  return nowIso().replace(/[:.]/g, '-');
}

function push(report: Report, stage: Stage, state: Record<string, unknown>): void {
  report.stage = stage;
  report.transitions.push({ at: nowIso(), stage, state });
  console.log(JSON.stringify({ event: 'evolution_feedback_live.transition', stage, ...state }));
}

function writeReport(report: Report): string {
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `evolution_feedback_live_${report.manifestId || 'no_manifest'}_${safeStamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2), 'utf8');
  return file;
}

function ensureSeedState(channelId: string): string {
  const db = DatabaseService.getInstance();
  db.prepare(`
    INSERT OR IGNORE INTO channels
    (id, name, niche, uploadFrequencyHours, status, survivalTier, lifecycleState)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(channelId, channelId, 'AI Tech', 24, 'active', 'NORMAL', 'THINK');

  const hasLegacyChannel = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'Channel'").get();
  if (hasLegacyChannel) {
    db.prepare(`
      INSERT OR IGNORE INTO Channel
      (id, name, niche, uploadFrequencyHours, status, survivalTier, lifecycleState)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(channelId, channelId, 'AI Tech', 24, 'active', 'NORMAL', 'THINK');
  }

  const geneId = `E2E_GENE_${channelId}`;
  const geneColumns = new Set((db.prepare('PRAGMA table_info(viral_genes)').all() as Array<{ name: string }>).map(column => column.name));
  if (geneColumns.has('sourceChannelId')) {
    db.prepare(`
      INSERT OR REPLACE INTO viral_genes (id, sourceChannelId, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      geneId,
      channelId,
      channelId,
      3.1,
      JSON.stringify(['AI', 'Tech', 'Retention']),
      'Use a fast AI reveal with a measurable before/after contrast and a visible replay trigger.',
      Date.now()
    );
  } else {
    db.prepare(`
      INSERT OR REPLACE INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      geneId,
      channelId,
      3.1,
      JSON.stringify(['AI', 'Tech', 'Retention']),
      'Use a fast AI reveal with a measurable before/after contrast and a visible replay trigger.',
      Date.now()
    );
  }

  db.prepare(`
    INSERT OR REPLACE INTO retention_snapshots (
      id, channelId, videoUrl, retentionRate, avdPercent, first3sHold, completionRate,
      engagementVelocity, likeRate, commentRate, trendAlignment, genomeSignature, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `RET_${geneId}`,
    channelId,
    'https://youtu.be/e2e-seed',
    0.78,
    84,
    0.9,
    0.72,
    0.4,
    0.02,
    0.01,
    0.82,
    '{"keywordCluster":["AI","Tech","Retention"]}',
    Date.now()
  );

  db.prepare(`
    INSERT OR REPLACE INTO gene_fitness (
      geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
      lastApv, lastRetentionRate, lastTrendAlignment, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(geneId, channelId, 'elite', '[]', 0.84, 0.78, 3.1, 0.78, 0.82, Date.now());

  db.prepare(`
    INSERT OR REPLACE INTO gene_fitness (
      geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
      lastApv, lastRetentionRate, lastTrendAlignment, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(`E2E_PRUNED_${channelId}`, channelId, 'pruned', JSON.stringify(['low_hook']), 0.18, 0.3, 0.5, 0.26, 0.2, Date.now());

  return geneId;
}

function assertStandardGenome(value: string | null | undefined): Record<string, unknown> {
  if (!value) throw new Error('Manifest is missing genomeSignature.');
  const genome = JSON.parse(value);
  for (const key of [
    'hookWindowSeconds',
    'averageShotDurationSeconds',
    'cutFrequency',
    'introFps',
    'peakFps',
    'patternInterruptSecond',
    'payoffSecond',
    'keywordCluster',
    'captionDensity',
    'loopClosure'
  ]) {
    if (!(key in genome)) throw new Error(`genomeSignature missing RetentionGenome key: ${key}`);
  }
  if (!Array.isArray(genome.keywordCluster)) {
    throw new Error('genomeSignature.keywordCluster must be an array.');
  }
  return genome;
}

function assertAsset(filePath: string): { assetPath: string; assetBytes: number } {
  const assetPath = path.resolve(filePath);
  if (!fs.existsSync(assetPath)) throw new Error(`Generated asset does not exist: ${assetPath}`);
  const assetBytes = fs.statSync(assetPath).size;
  if (assetBytes < 100_000) throw new Error(`Generated asset is too small: ${assetBytes}`);
  return { assetPath, assetBytes };
}

function isolateManifestForHarness(manifestId: string, status?: string): void {
  const db = DatabaseService.getInstance();
  const updates: Record<string, string | number | null> = {
    workflowOwner: 'E2E_EVOLUTION_FEEDBACK',
    updatedAt: Date.now()
  };
  if (status) {
    updates.status = status;
    updates.processingStatus = status;
    updates.youtubeStatus = 'SKIPPED';
  }

  const entries = Object.entries(updates);
  db.prepare(`UPDATE manifests SET ${entries.map(([key]) => `${key} = ?`).join(', ')} WHERE id = ?`)
    .run(...entries.map(([, value]) => value), manifestId);
}

function runPublishHarness(manifestId: string): void {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(npx, ['tsx', 'scripts/e2e_asset_publish_feedback.ts', '--manifest', manifestId], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: process.env
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Asset publish feedback harness failed with exit code ${result.status}`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs();
  const report: Report = {
    startedAt: nowIso(),
    stage: 'PREPARE',
    status: 'FAILED',
    channelId: args.channelId,
    platform: args.platform,
    transitions: []
  };

  try {
    const seedGeneId = ensureSeedState(args.channelId);
    push(report, 'PREPARE', {
      channelId: args.channelId,
      platform: args.platform,
      seedGeneId,
      collectSense: args.collectSense,
      realDecide: args.realDecide,
      generate: args.generate,
      publish: args.publish
    });

    const service = new ClosedLoopEvolutionService();
    const result = await service.runClosedLoop({
      channelId: args.channelId,
      preferredPlatform: args.platform,
      collectSense: args.collectSense,
      createManifest: true,
      senseResponses: args.collectSense ? undefined : {
        channelOverview: '{"views": 25000, "subscribersDelta": 45, "avdSeconds": 52, "lifecycleStage": "VIRAL"}',
        videoPerformance: '{"algorithmScore": 0.92, "viralSignals": ["Extreme APV", "High Loop Rate"], "hasExtremeApv": true, "apv": 0.88}',
        trafficAudience: '{"goldenHoursUTC": "18:00", "shortsFeedShare": 89, "firstHourVelocity": 1450}',
        engagementComments: '{"socialProofMultiplier": 1.4, "likeRate": 8.5, "audienceDemand": "high", "sentiment": "POSITIVE"}'
      },
      rawPlan: args.realDecide ? undefined : JSON.stringify({
        title: 'Wait! The machine answered instantly',
        description: 'A safe slapstick short built from live feedback signals.',
        pinnedComment: 'Wait! Did the ending loop catch you?',
        preferredPlatform: args.platform,
        videoPrompt: 'CCTV footage of a generic adult shopper rudely tapping an unbranded self-checkout machine. The screen flashes red, the machine sprays harmless foam on the shopper jacket, and the final frame matches the opening frame for a seamless loop. Photorealistic grainy low-fi vertical recording, no text, no logos, no brands, no injuries.',
        viralProtocol: {
          hookWindowSeconds: 0.8,
          patternInterruptSecond: 1.2,
          maxShotDurationSeconds: 2.5,
          payoffStartSecond: 4.5,
          payoffEndSecond: 7.5,
          totalDurationSeconds: 8.9,
          loopClosure: true,
          requiredAesthetic: 'CCTV footage',
          conflictType: 'Human vs Smart Device'
        },
        tags: ['AI', 'Shorts'],
        playlists: ['Shorts'],
        alteredContent: 'YES',
        scheduledDate: null,
        scheduledTime: null
      })
    });

    report.runId = result.runId;
    report.manifestId = result.manifestId;
    report.sourceGeneId = result.feedback.selectedGene?.id || null;
    push(report, 'EVOLUTION_CREATED', {
      runId: result.runId,
      manifestId: result.manifestId,
      signalLevel: result.signal.signalLevel,
      selectedGene: result.feedback.selectedGene?.id || null
    });

    if (!result.manifestId) throw new Error('Evolution run did not create a manifest.');
    isolateManifestForHarness(result.manifestId);
    const db = DatabaseService.getInstance();
    const manifest = db.prepare('SELECT * FROM manifests WHERE id = ?').get(result.manifestId) as any;
    if (!manifest) throw new Error(`Manifest not found after evolution run: ${result.manifestId}`);
    if (!manifest.sourceGeneId) throw new Error('Manifest did not persist sourceGeneId.');
    if (!String(manifest.videoPrompt || '').includes('[RETENTION_GENOME]')) {
      throw new Error('Manifest videoPrompt is missing retention genome directive.');
    }
    if (!String(manifest.videoPrompt || '').includes('[FAILURE_IMMUNITY]')) {
      throw new Error('Manifest videoPrompt is missing failure-immunity directive.');
    }
    assertStandardGenome(manifest.genomeSignature);
    push(report, 'MANIFEST_VALIDATED', {
      manifestId: manifest.id,
      sourceGeneId: manifest.sourceGeneId,
      hasGenomeSignature: Boolean(manifest.genomeSignature)
    });

    if (!args.generate) {
      isolateManifestForHarness(manifest.id, 'E2E_VALIDATED');
    }

    if (args.generate) {
      const localVideoPath = await VideoGenerationService.generateVideo(
        manifest.id,
        manifest.videoPrompt,
        manifest.preferredPlatform || args.platform,
        { recoverOnly: args.recoverOnly }
      );
      const asset = assertAsset(localVideoPath);
      report.assetPath = asset.assetPath;
      report.assetBytes = asset.assetBytes;
      push(report, 'ASSET_GENERATED', asset);
    }

    if (args.publish) {
      if (!args.generate) {
        throw new Error('--publish requires --generate so the manifest has a fresh local asset.');
      }
      runPublishHarness(manifest.id);
      const published = db.prepare(`
        SELECT id, youtubeUrl, youtubeVideoId, learningStatus, sourceGeneId
        FROM manifests
        WHERE id = ?
      `).get(manifest.id) as any;
      const fitness = db.prepare('SELECT status FROM gene_fitness WHERE geneId = ?').get(published.sourceGeneId) as { status?: string } | undefined;
      report.youtubeUrl = published.youtubeUrl || null;
      report.youtubeVideoId = published.youtubeVideoId || null;
      report.learningStatus = published.learningStatus || null;
      report.geneFitnessStatus = fitness?.status || null;

      if (published.learningStatus !== 'COMPLETED') {
        throw new Error(`Learning did not complete after publish. learningStatus=${published.learningStatus}`);
      }
      if (!fitness?.status) {
        throw new Error(`No gene_fitness row found for sourceGeneId=${published.sourceGeneId}`);
      }
      push(report, 'PUBLISH_COMPLETED', {
        youtubeUrl: published.youtubeUrl,
        youtubeVideoId: published.youtubeVideoId,
        learningStatus: published.learningStatus,
        geneFitnessStatus: fitness.status
      });
    }

    report.status = 'PASSED';
  } catch (error: any) {
    report.stage = 'FAILED';
    report.error = error?.message || String(error);
    throw error;
  } finally {
    report.finishedAt = nowIso();
    const reportPath = writeReport(report);
    console.log(JSON.stringify({ event: 'evolution_feedback_live.report', reportPath, status: report.status }));
  }
}

main().catch(error => {
  console.error(`[EVOLUTION-FEEDBACK-LIVE] ${error?.message || error}`);
  process.exitCode = 1;
});
