import fs from 'fs';
import path from 'path';
import { DatabaseService } from './databaseService';

export type ReadinessQueueMetrics = {
  total: number;
  planned: number;
  generating: number;
  generatedAsset: number;
  uploadingDom: number;
  scheduled: number;
  publishVerifying: number;
  published: number;
  uploadFailed: number;
  generationFailed: number;
  expiredLeases: number;
  activeBacklog: number;
  oldestActive: Array<{
    id: string;
    status: string;
    processingStatus: string | null;
    leaseUntil: number | null;
    updatedAt: number | null;
    lastError: string | null;
    errorCategory: string | null;
    nextRetryAt: number | null;
  }>;
};

export type ReadinessReport = {
  timestamp: string;
  ok: boolean;
  thresholds: {
    maxActiveBacklog: number;
    maxExpiredLeases: number;
    maxOldestActiveAgeMs: number;
  };
  checks: {
    db: { ok: boolean; error?: string };
    auth: { enabled: boolean };
    youtube: { accessTokenPresent: boolean };
    playwright: { fleetDirPresent: boolean; karenProfilePresent: boolean };
    orchestrator: { disabled: boolean };
    queue: ReadinessQueueMetrics | null;
  };
  reasons: string[];
};

function safeNumber(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function safeString(value: unknown): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  const numeric = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'y', 'on'].includes(String(raw).trim().toLowerCase());
}

function resolveProfileDir(profileId: string): string {
  return path.join(process.cwd(), '.playwright-fleet', `profile_${profileId}`);
}

function getQueueMetrics(db: ReturnType<typeof DatabaseService.getInstance>): ReadinessQueueMetrics {
  const now = Date.now();
  const counts = db.prepare(`
    SELECT
      COUNT(1) as total,
      SUM(CASE WHEN status = 'PLANNED' THEN 1 ELSE 0 END) as planned,
      SUM(CASE WHEN status = 'GENERATING' THEN 1 ELSE 0 END) as generating,
      SUM(CASE WHEN status = 'GENERATED_ASSET' THEN 1 ELSE 0 END) as generatedAsset,
      SUM(CASE WHEN status = 'UPLOADING_DOM' THEN 1 ELSE 0 END) as uploadingDom,
      SUM(CASE WHEN status = 'SCHEDULED' THEN 1 ELSE 0 END) as scheduled,
      SUM(CASE WHEN status = 'PUBLISH_VERIFYING' THEN 1 ELSE 0 END) as publishVerifying,
      SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) as published,
      SUM(CASE WHEN status = 'UPLOAD_FAILED' THEN 1 ELSE 0 END) as uploadFailed,
      SUM(CASE WHEN status = 'GENERATION_FAILED' THEN 1 ELSE 0 END) as generationFailed,
      SUM(CASE WHEN COALESCE(leaseUntil, 0) > 0 AND leaseUntil <= ? THEN 1 ELSE 0 END) as expiredLeases
    FROM manifests
  `).get(now) as any;

  const oldestActive = db.prepare(`
    SELECT
      id,
      status,
      processingStatus,
      leaseUntil,
      updatedAt,
      lastError,
      errorCategory,
      nextRetryAt
    FROM manifests
    WHERE status IN ('PLANNED', 'GENERATING', 'GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING')
    ORDER BY COALESCE(updatedAt, 0) ASC
    LIMIT 10
  `).all() as any[];

  const metrics: ReadinessQueueMetrics = {
    total: safeNumber(counts?.total),
    planned: safeNumber(counts?.planned),
    generating: safeNumber(counts?.generating),
    generatedAsset: safeNumber(counts?.generatedAsset),
    uploadingDom: safeNumber(counts?.uploadingDom),
    scheduled: safeNumber(counts?.scheduled),
    publishVerifying: safeNumber(counts?.publishVerifying),
    published: safeNumber(counts?.published),
    uploadFailed: safeNumber(counts?.uploadFailed),
    generationFailed: safeNumber(counts?.generationFailed),
    expiredLeases: safeNumber(counts?.expiredLeases),
    activeBacklog: 0,
    oldestActive: oldestActive.map((row) => ({
      id: safeString(row?.id),
      status: safeString(row?.status),
      processingStatus: typeof row?.processingStatus === 'string' ? row.processingStatus : null,
      leaseUntil: typeof row?.leaseUntil === 'number' ? row.leaseUntil : null,
      updatedAt: typeof row?.updatedAt === 'number' ? row.updatedAt : null,
      lastError: typeof row?.lastError === 'string' ? row.lastError : null,
      errorCategory: typeof row?.errorCategory === 'string' ? row.errorCategory : null,
      nextRetryAt: typeof row?.nextRetryAt === 'number' ? row.nextRetryAt : null,
    })),
  };
  metrics.activeBacklog =
    metrics.planned
    + metrics.generating
    + metrics.generatedAsset
    + metrics.uploadingDom
    + metrics.scheduled
    + metrics.publishVerifying;
  return metrics;
}

export function computeReadiness(): ReadinessReport {
  const timestamp = new Date().toISOString();
  const now = Date.now();
  const reasons: string[] = [];
  const requireYoutubeAccessToken = envBool('REQUIRE_YOUTUBE_ACCESS_TOKEN', false);
  const thresholds = {
    maxActiveBacklog: envNumber('QUEUE_MAX_ACTIVE_BACKLOG', envNumber('QUEUE_MAX_TOTAL_BACKLOG', 50)),
    maxExpiredLeases: envNumber('QUEUE_MAX_EXPIRED_LEASES', 0),
    maxOldestActiveAgeMs: envNumber('READY_MAX_OLDEST_ACTIVE_AGE_MS', 0),
  };
  const checks: ReadinessReport['checks'] = {
    db: { ok: false },
    auth: { enabled: Boolean(process.env.MCN_AUTH_TOKEN) },
    youtube: { accessTokenPresent: Boolean(process.env.YOUTUBE_ACCESS_TOKEN) },
    playwright: {
      fleetDirPresent: fs.existsSync(path.join(process.cwd(), '.playwright-fleet')),
      karenProfilePresent: fs.existsSync(resolveProfileDir('KAREN_AI')),
    },
    orchestrator: { disabled: process.env.DISABLE_AUTONOMOUS_LOOP === 'true' },
    queue: null,
  };

  try {
    const db = DatabaseService.getInstance();
    db.prepare('SELECT 1 as ok').get();
    checks.db.ok = true;
    checks.queue = getQueueMetrics(db);
  } catch (error: any) {
    checks.db.ok = false;
    checks.db.error = error?.message || String(error);
    reasons.push('db_unavailable');
  }

  if (requireYoutubeAccessToken && !checks.youtube.accessTokenPresent) reasons.push('youtube_access_token_missing');
  if (!checks.playwright.fleetDirPresent) reasons.push('playwright_fleet_dir_missing');
  if (!checks.playwright.karenProfilePresent) reasons.push('playwright_profile_karen_missing');
  if (checks.queue) {
    if (checks.queue.activeBacklog > thresholds.maxActiveBacklog) {
      reasons.push(`active_backlog_gt_${thresholds.maxActiveBacklog}`);
    }

    if (checks.queue.expiredLeases > thresholds.maxExpiredLeases) {
      reasons.push(`expired_leases_gt_${thresholds.maxExpiredLeases}`);
    }

    if (thresholds.maxOldestActiveAgeMs > 0 && checks.queue.oldestActive.length > 0) {
      const oldestUpdatedAt = checks.queue.oldestActive
        .map(row => (typeof row.updatedAt === 'number' ? row.updatedAt : null))
        .filter((value): value is number => typeof value === 'number' && value > 0)
        .sort((a, b) => a - b)[0];

      if (typeof oldestUpdatedAt === 'number') {
        const ageMs = Math.max(0, now - oldestUpdatedAt);
        if (ageMs > thresholds.maxOldestActiveAgeMs) {
          reasons.push(`oldest_active_age_ms_gt_${thresholds.maxOldestActiveAgeMs}`);
        }
      }
    }
  }

  const ok = reasons.length === 0 && checks.db.ok;
  return { timestamp, ok, thresholds, checks, reasons };
}
