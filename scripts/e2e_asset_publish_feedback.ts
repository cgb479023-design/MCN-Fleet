import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { MatrixUploader } from '../server/matrix/MatrixUploader';
import { AutoCommentService } from '../server/services/AutoCommentService';
import { DatabaseService } from '../server/services/databaseService';
import { ManifestLearningService } from '../server/services/ManifestLearningService';
import { ShortsMetadataContractService } from '../server/services/ShortsMetadataContractService';
import { VideoAssetQualityService, type VideoAssetQualityReport } from '../server/services/VideoAssetQualityService';

type ManifestRow = {
  id: string;
  channelId: string | null;
  title: string | null;
  description: string | null;
  pinnedComment: string | null;
  videoPath: string | null;
  localVideoPath: string | null;
  status: string | null;
  youtubeUrl: string | null;
  youtubeVideoId: string | null;
  tags?: string | null;
  playlists?: string | null;
  alteredContent?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  scheduledAtUtc?: string | null;
};

type Report = {
  manifestId: string;
  startedAt: string;
  finishedAt?: string;
  status: 'PASSED' | 'FAILED';
  stage: string;
  assetPath?: string;
  assetBytes?: number;
  assetQuality?: VideoAssetQualityReport;
  metadataValidation?: { passed: boolean; reasons: string[] };
  youtubeUrl?: string;
  youtubeVideoId?: string;
  publicVerification?: unknown;
  commentResult?: unknown;
  learningStatus?: string | null;
  learningSampleStatus?: string | null;
  learningDueAt?: number | null;
  error?: string;
  transitions: Array<{ at: string; stage: string; state: Record<string, unknown> }>;
};

type PreparedUploadMetadata = {
  title: string;
  description: string;
  pinnedComment: string;
  tags: string;
  playlists: string;
  alteredContent: string;
  scheduledDate: string | null;
  scheduledTime: string | null;
  scheduledAtUtc: string | null;
};

const db = DatabaseService.getInstance();
const reportDir = path.join(process.cwd(), '.runtime', 'asset-publish-feedback');

function argValue(name: string): string | undefined {
  const exact = `--${name}`;
  const prefixed = `${exact}=`;
  const index = process.argv.indexOf(exact);
  if (index >= 0) return process.argv[index + 1];
  const pair = process.argv.find(arg => arg.startsWith(prefixed));
  return pair ? pair.slice(prefixed.length) : undefined;
}

function positionalManifestId(): string | undefined {
  return process.argv.slice(2).find(arg => !arg.startsWith('-'));
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function envFlag(name: string, fallback = false): boolean {
  const value = String(process.env[name] || '').trim().toLowerCase();
  if (!value) return fallback;
  return ['1', 'true', 'yes'].includes(value);
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeStamp(): string {
  return nowIso().replace(/[:.]/g, '-');
}

function writeReport(report: Report): string {
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `asset_publish_feedback_${report.manifestId}_${safeStamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2), 'utf-8');
  return file;
}

function pushTransition(report: Report, stage: string, state: unknown): void {
  report.stage = stage;
  const payload = state && typeof state === 'object' ? state as Record<string, unknown> : { value: state };
  report.transitions.push({ at: nowIso(), stage, state: payload });
  console.log(JSON.stringify({ event: 'asset_publish_feedback.transition', stage, ...payload }));
}

function updateManifest(id: string, values: Record<string, string | number | null>): void {
  const entries = Object.entries(values);
  if (!entries.length) return;
  const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
  db.prepare(`UPDATE manifests SET ${assignments}, updatedAt = ? WHERE id = ?`)
    .run(...entries.map(([, value]) => value), Date.now(), id);
}

function pickManifest(): ManifestRow {
  const requestedId = argValue('manifest') || positionalManifestId();
  if (requestedId) {
    const row = db.prepare('SELECT * FROM manifests WHERE id = ?').get(requestedId) as ManifestRow | undefined;
    if (!row) throw new Error(`Manifest not found: ${requestedId}`);
    return row;
  }

  const row = db.prepare(`
    SELECT * FROM manifests
    WHERE status = 'GENERATED_ASSET'
      AND localVideoPath IS NOT NULL
      AND localVideoPath != ''
    ORDER BY COALESCE(updatedAt, timestamp, 0) DESC
    LIMIT 1
  `).get() as ManifestRow | undefined;

  if (!row) {
    throw new Error('No GENERATED_ASSET manifest with localVideoPath was found.');
  }
  return row;
}

function resolveAsset(row: ManifestRow): { assetPath: string; assetBytes: number } {
  const assetPath = row.localVideoPath || row.videoPath || '';
  if (!assetPath) throw new Error(`Manifest ${row.id} has no local asset path.`);
  if (!fs.existsSync(assetPath)) throw new Error(`Asset file does not exist: ${assetPath}`);

  const stat = fs.statSync(assetPath);
  if (!stat.isFile()) throw new Error(`Asset path is not a file: ${assetPath}`);
  if (stat.size < 100_000) throw new Error(`Asset is too small for strict-real upload validation: ${stat.size} bytes.`);

  return { assetPath, assetBytes: stat.size };
}

function assertUploadableAsset(report: Report, row: ManifestRow, assetPath: string): VideoAssetQualityReport {
  const quality = VideoAssetQualityService.inspect(assetPath);
  report.assetQuality = quality;
  updateManifest(row.id, {
    assetQualityStatus: quality.status,
    assetQualityJson: JSON.stringify(quality),
    assetHash: quality.sha256
  });
  if (quality.status !== 'PASSED') {
    throw new Error(`Asset quality gate failed before upload: ${quality.reasons.join(', ')}`);
  }

  const duplicate = quality.sha256 ? db.prepare(`
    SELECT id, youtubeUrl, status
    FROM manifests
    WHERE id != ?
      AND assetHash = ?
      AND status IN ('GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
    ORDER BY updatedAt DESC
    LIMIT 1
  `).get(row.id, quality.sha256) as { id: string; youtubeUrl?: string | null; status: string } | undefined : undefined;
  if (duplicate) {
    throw new Error(`Duplicate active asset hash before upload: ${duplicate.id} (${duplicate.status}).`);
  }
  return quality;
}

function prepareUploadMetadata(report: Report, row: ManifestRow, title: string, description: string, pinnedComment: string): PreparedUploadMetadata {
  const candidate = {
    ...row,
    title,
    description,
    pinnedComment,
    alteredContent: row.alteredContent || 'YES',
  };
  const validation = ShortsMetadataContractService.validate(candidate);
  if (validation.passed) {
    updateManifest(row.id, {
      metadataContractStatus: 'PASSED',
      metadataRepairJson: JSON.stringify({ validation, source: 'asset_publish_feedback_preflight' }),
      metadataRepairedAt: null,
    });
    report.metadataValidation = { passed: true, reasons: [] };
    return {
      title,
      description,
      pinnedComment,
      tags: String(row.tags || JSON.stringify(validation.tags)),
      playlists: String(row.playlists || JSON.stringify(validation.playlists)),
      alteredContent: 'YES',
      scheduledDate: row.scheduledDate || null,
      scheduledTime: row.scheduledTime || null,
      scheduledAtUtc: row.scheduledAtUtc || null,
    };
  }

  const repair = ShortsMetadataContractService.repair(candidate, db);
  report.metadataValidation = { passed: repair.validation.passed, reasons: repair.validation.reasons };
  if (!repair.validation.passed) {
    throw new Error(`Immediate upload metadata gate failed after repair: ${repair.validation.reasons.join(', ')}`);
  }

  updateManifest(row.id, {
    title: repair.repaired.title,
    description: repair.repaired.description,
    tags: repair.repaired.tags,
    playlists: repair.repaired.playlists,
    alteredContent: repair.repaired.alteredContent,
    scheduledDate: repair.repaired.scheduledDate,
    scheduledTime: repair.repaired.scheduledTime,
    scheduledAtUtc: repair.repaired.scheduledAtUtc,
    metadataContractStatus: 'REPAIRED',
    metadataRepairJson: JSON.stringify({
      changedFields: repair.changedFields,
      validation: repair.validation,
      source: 'asset_publish_feedback_preflight',
    }),
    metadataRepairedAt: Date.now(),
  });

  return {
    title: repair.repaired.title,
    description: repair.repaired.description,
    pinnedComment,
    tags: repair.repaired.tags,
    playlists: repair.repaired.playlists,
    alteredContent: repair.repaired.alteredContent,
    scheduledDate: repair.repaired.scheduledDate,
    scheduledTime: repair.repaired.scheduledTime,
    scheduledAtUtc: repair.repaired.scheduledAtUtc,
  };
}

async function verifyPublicVideo(youtubeUrl: string, expectedTitle: string) {
  const oEmbed = await verifyPublicVideoViaOEmbed(youtubeUrl, expectedTitle).catch(() => null);
  if (oEmbed) return oEmbed;

  const browser = await chromium.launch({ headless: process.env.HEADLESS !== 'false' });
  const page = await browser.newPage();
  try {
    await page.goto(youtubeUrl, { waitUntil: 'commit', timeout: 45000 });
    await page.waitForTimeout(5000);
    const bodyText = await page.locator('body').innerText({ timeout: 10000 }).catch(() => '');
    const pageTitle = await page.title().catch(() => '');
    const blocked = /video unavailable|private video|sign in to confirm|this video is unavailable|removed by the uploader/i.test(bodyText);
    if (blocked) {
      throw new Error(`Published video is not publicly viewable yet: ${youtubeUrl}`);
    }
    const titleMatched = titleMatches(pageTitle, expectedTitle);
    if (!titleMatched) {
      throw new Error(`Published video title mismatch. expected="${expectedTitle}" actual="${pageTitle}"`);
    }
    return {
      url: page.url(),
      pageTitle,
      expectedTitle,
      titleMatched,
      bodySample: bodyText.replace(/\s+/g, ' ').slice(0, 300)
    };
  } finally {
    await browser.close();
  }
}

async function verifyPublicVideoViaOEmbed(youtubeUrl: string, expectedTitle: string) {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(endpoint, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`YouTube oEmbed returned ${response.status}`);
    }
    const data = await response.json() as {
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
      provider_name?: string;
    };
    const pageTitle = String(data.title || '');
    const titleMatched = titleMatches(pageTitle, expectedTitle);
    if (!titleMatched) {
      throw new Error(`YouTube oEmbed title mismatch. expected="${expectedTitle}" actual="${pageTitle}"`);
    }
    return {
      url: youtubeUrl,
      provider: 'youtube_oembed',
      providerName: data.provider_name || 'YouTube',
      pageTitle,
      expectedTitle,
      titleMatched,
      authorName: data.author_name || '',
      authorUrl: data.author_url || '',
      thumbnailUrl: data.thumbnail_url || ''
    };
  } finally {
    clearTimeout(timer);
  }
}

function titleMatches(actualTitle: string, expectedTitle: string): boolean {
  const actual = String(actualTitle || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const expected = String(expectedTitle || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!actual || !expected) return false;
  const probe = expected.slice(0, Math.min(40, Math.max(12, expected.length)));
  return actual.includes(probe);
}

function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean);
  } catch {
    // fall back to comma split
  }
  return value.split(',').map(item => item.trim()).filter(Boolean);
}

async function waitForScheduledPublishWindow(report: Report, rowId: string, scheduledAtUtc: string | null): Promise<void> {
  if (!scheduledAtUtc) return;

  const scheduledAt = Date.parse(scheduledAtUtc);
  if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) return;

  const graceMs = Number(process.env.E2E_SCHEDULE_VERIFY_GRACE_MS || 90_000);
  const maxWaitMs = Number(process.env.E2E_SCHEDULE_VERIFY_MAX_WAIT_MS || 20 * 60_000);
  const waitMs = scheduledAt + graceMs - Date.now();
  if (waitMs > maxWaitMs) {
    throw new Error(`Scheduled publish is too far in the future for E2E verification: ${scheduledAtUtc}`);
  }

  updateManifest(rowId, {
    status: 'SCHEDULED',
    youtubeStatus: 'SCHEDULED',
    processingStatus: 'SCHEDULED_WAITING_FOR_PUBLIC_VERIFY',
    lastCheckedAt: Date.now()
  });
  pushTransition(report, 'SCHEDULED_WAIT', { scheduledAtUtc, waitMs });
  await new Promise(resolve => setTimeout(resolve, Math.max(0, waitMs)));
  updateManifest(rowId, {
    status: 'PUBLISH_VERIFYING',
    youtubeStatus: 'VERIFYING',
    processingStatus: 'PUBLISH_VERIFYING',
    lastCheckedAt: Date.now()
  });
}

async function main(): Promise<void> {
  const row = pickManifest();
  const report: Report = {
    manifestId: row.id,
    startedAt: nowIso(),
    status: 'FAILED',
    stage: 'PREPARE',
    transitions: []
  };

  const { assetPath, assetBytes } = resolveAsset(row);
  report.assetPath = assetPath;
  report.assetBytes = assetBytes;
  const quality = assertUploadableAsset(report, row, assetPath);

  const channelId = row.channelId || 'KAREN_AI';
  const forceUpload = hasFlag('force-upload');
  const resumePublished = hasFlag('resume-published');
  const hasPublishedVideo = Boolean(row.youtubeUrl && row.youtubeVideoId && row.status === 'PUBLISHED');
  const shouldUpload = forceUpload || !resumePublished || !hasPublishedVideo;
  const title = !shouldUpload && row.title ? row.title : (row.title || `Wait for it... AI upload proof snaps back 😱`).slice(0, 79);
  const description = !shouldUpload && row.description ? row.description : [
    'Strict-real MCN Fleet verification upload.',
    `Manifest: ${row.id}`,
    `Asset bytes: ${assetBytes}`,
    "Subscribe or you're next 🤖🎯",
    'AI-generated satire comedy. Altered/synthetic content.'
  ].join('\n');
  const pinnedComment = !shouldUpload && row.pinnedComment
    ? row.pinnedComment
    : 'E2E verification comment: upload, publish, comment, and learning feedback loop.';
  const uploadMetadata = shouldUpload
    ? prepareUploadMetadata(report, row, title, description, pinnedComment)
    : {
        title,
        description,
        pinnedComment,
        tags: String(row.tags || '[]'),
        playlists: String(row.playlists || '[]'),
        alteredContent: row.alteredContent || 'YES',
        scheduledDate: row.scheduledDate || null,
        scheduledTime: row.scheduledTime || null,
        scheduledAtUtc: row.scheduledAtUtc || null,
      };

  updateManifest(row.id, {
    title: uploadMetadata.title,
    description: uploadMetadata.description,
    pinnedComment: uploadMetadata.pinnedComment,
    tags: uploadMetadata.tags,
    playlists: uploadMetadata.playlists,
    alteredContent: uploadMetadata.alteredContent,
    scheduledDate: uploadMetadata.scheduledDate,
    scheduledTime: uploadMetadata.scheduledTime,
    scheduledAtUtc: uploadMetadata.scheduledAtUtc,
    videoPath: shouldUpload ? assetPath : row.youtubeUrl,
    localVideoPath: assetPath,
    status: shouldUpload ? 'UPLOADING_DOM' : 'PUBLISHED',
    processingStatus: 'ASSET_READY',
    workflowOwner: 'E2E_ASSET_PUBLISH_FEEDBACK',
    youtubeStatus: shouldUpload ? 'UPLOADING' : 'PUBLISHED',
    commentStatus: 'PENDING',
    ownerCommentStatus: 'PENDING',
    pinnedCommentStatus: 'PENDING',
    ghostCommentStatus: 'NOT_REQUESTED',
    learningStatus: 'PENDING',
    uploadProgress: shouldUpload ? 0 : 100,
    lastError: null,
    lastUploadError: null,
    lastCommentError: null,
    assetQualityStatus: quality.status,
    assetQualityJson: JSON.stringify(quality),
    assetHash: quality.sha256
  });
  pushTransition(report, 'PREPARED', { manifestId: row.id, channelId, assetPath, assetBytes, shouldUpload });

  let uploader: MatrixUploader | null = null;
  let youtubeUrl = row.youtubeUrl || '';
  let youtubeVideoId = row.youtubeVideoId || '';
  try {
    if (shouldUpload) {
      uploader = new MatrixUploader(channelId);
      pushTransition(report, 'UPLOAD_STARTED', { title: uploadMetadata.title, scheduledAtUtc: uploadMetadata.scheduledAtUtc });
      const uploadResult = await uploader.uploadAndIgnite(
        assetPath,
        channelId,
        uploadMetadata.title,
        uploadMetadata.description,
        uploadMetadata.pinnedComment,
        uploadMetadata.scheduledDate || undefined,
        uploadMetadata.scheduledTime || undefined,
        (progress, statusText) => {
          updateManifest(row.id, {
            uploadProgress: progress,
            processingStatus: statusText,
            lastCheckedAt: Date.now()
          });
        },
        {
          tags: parseList(uploadMetadata.tags),
          playlists: parseList(uploadMetadata.playlists),
          alteredContent: 'YES',
          scheduledAtUtc: uploadMetadata.scheduledAtUtc,
          strictMetadata: envFlag('E2E_STRICT_UPLOAD_METADATA', true)
        }
      );
      youtubeUrl = uploadResult.youtubeUrl;
      youtubeVideoId = uploadResult.youtubeVideoId;
      report.youtubeUrl = youtubeUrl;
      report.youtubeVideoId = youtubeVideoId;

      updateManifest(row.id, {
        status: uploadMetadata.scheduledAtUtc ? 'SCHEDULED' : 'PUBLISH_VERIFYING',
        youtubeStatus: uploadMetadata.scheduledAtUtc ? 'SCHEDULED' : 'PROCESSING',
        youtubeUrl,
        youtubeVideoId,
        videoPath: youtubeUrl,
        uploadProgress: 100,
        lastCheckedAt: Date.now()
      });
      pushTransition(report, 'UPLOAD_COMPLETED', uploadResult);
      await uploader.cleanup();
      uploader = null;
    } else {
      report.youtubeUrl = youtubeUrl;
      report.youtubeVideoId = youtubeVideoId;
      pushTransition(report, 'RESUME_PUBLISHED', { youtubeUrl, youtubeVideoId });
    }

    await waitForScheduledPublishWindow(report, row.id, shouldUpload ? uploadMetadata.scheduledAtUtc : null);
    const publicVerification = await verifyPublicVideo(youtubeUrl, uploadMetadata.title);
    report.publicVerification = publicVerification;
    updateManifest(row.id, {
      status: 'PUBLISHED',
      youtubeStatus: 'PUBLISHED',
      ...(shouldUpload ? { publishedAt: Date.now() } : {}),
      lastCheckedAt: Date.now()
    });
    pushTransition(report, 'PUBLISHED_VERIFIED', publicVerification);

    pushTransition(report, 'COMMENT_STARTED', { youtubeUrl });
    updateManifest(row.id, {
      commentStatus: 'POSTING',
      ownerCommentStatus: 'POSTING',
      pinnedCommentStatus: 'POSTING'
    });
    const commentResult = await AutoCommentService.postInitialComments(youtubeUrl, channelId, uploadMetadata.pinnedComment);
    report.commentResult = commentResult;
    updateManifest(row.id, {
      commentStatus: commentResult.commentStatus,
      ownerCommentStatus: commentResult.commentStatus,
      pinnedCommentStatus: commentResult.pinnedCommentStatus,
      lastCommentError: null
    });
    pushTransition(report, 'COMMENT_POSTED', commentResult);

    const freshRow = db.prepare('SELECT * FROM manifests WHERE id = ?').get(row.id) as ManifestRow;
    await new ManifestLearningService().observePublishedManifest(freshRow);
    const learned = db.prepare(`
      SELECT learningStatus, learningSampleStatus, learningDueAt
      FROM manifests
      WHERE id = ?
    `).get(row.id) as { learningStatus: string | null; learningSampleStatus: string | null; learningDueAt: number | null };
    report.learningStatus = learned.learningStatus;
    report.learningSampleStatus = learned.learningSampleStatus;
    report.learningDueAt = learned.learningDueAt;
    pushTransition(report, 'LEARNING_COMPLETED', {
      learningStatus: learned.learningStatus,
      learningSampleStatus: learned.learningSampleStatus,
      learningDueAt: learned.learningDueAt
    });

    const delayedScoringAccepted = learned.learningStatus === 'INSUFFICIENT_SAMPLE' && Number(learned.learningDueAt) > Date.now();
    report.status = learned.learningStatus === 'COMPLETED' || delayedScoringAccepted ? 'PASSED' : 'FAILED';
    if (report.status !== 'PASSED') {
      throw new Error(`Learning did not complete or schedule delayed scoring. learningStatus=${learned.learningStatus}`);
    }
  } catch (error: any) {
    const message = error?.message || String(error);
    report.error = message;
    if (report.stage.startsWith('UPLOAD')) {
      updateManifest(row.id, { status: 'UPLOAD_FAILED', youtubeStatus: 'FAILED', lastUploadError: message });
    } else if (report.stage.startsWith('COMMENT')) {
      updateManifest(row.id, { commentStatus: 'FAILED', ownerCommentStatus: 'FAILED', lastCommentError: message });
    } else if (report.stage.startsWith('LEARNING')) {
      updateManifest(row.id, { learningStatus: 'FAILED', lastError: message });
    } else {
      updateManifest(row.id, { lastError: message });
    }
    throw error;
  } finally {
    if (uploader) await uploader.cleanup();
    report.finishedAt = nowIso();
    const reportPath = writeReport(report);
    console.log(JSON.stringify({ event: 'asset_publish_feedback.report', reportPath, status: report.status }));
  }
}

main().catch(error => {
  console.error(`[ASSET-PUBLISH-FEEDBACK] ${error?.message || error}`);
  process.exitCode = 1;
});
