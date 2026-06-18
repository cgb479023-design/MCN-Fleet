import fs from 'fs';
import path from 'path';
import { DatabaseService } from '../server/services/databaseService';

type QueueHealthReport = {
  timestamp: string;
  ok: boolean;
  dbPath: string;
  reasons: string[];
  metrics: {
    total: number;
    activeBacklog: number;
    planned: number;
    generating: number;
    generatedAsset: number;
    uploadingDom: number;
    scheduled: number;
    publishVerifying: number;
    published: number;
    generationFailed: number;
    uploadFailed: number;
    expiredLeases: number;
  };
  thresholds: {
    maxActiveBacklog: number;
    maxExpiredLeases: number;
  };
};

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  const numeric = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
}

function safeNumber(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function main() {
  const timestamp = new Date().toISOString();
  const dbPath = path.join(process.cwd(), 'platform.db');
  const dbExists = fs.existsSync(dbPath);
  const db = DatabaseService.getInstance();
  const now = Date.now();

  const row = db.prepare(`
    SELECT
      COUNT(1) as total,
      SUM(CASE WHEN status = 'PLANNED' THEN 1 ELSE 0 END) as planned,
      SUM(CASE WHEN status = 'GENERATING' THEN 1 ELSE 0 END) as generating,
      SUM(CASE WHEN status = 'GENERATED_ASSET' THEN 1 ELSE 0 END) as generatedAsset,
      SUM(CASE WHEN status = 'UPLOADING_DOM' THEN 1 ELSE 0 END) as uploadingDom,
      SUM(CASE WHEN status = 'SCHEDULED' THEN 1 ELSE 0 END) as scheduled,
      SUM(CASE WHEN status = 'PUBLISH_VERIFYING' THEN 1 ELSE 0 END) as publishVerifying,
      SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) as published,
      SUM(CASE WHEN status = 'GENERATION_FAILED' THEN 1 ELSE 0 END) as generationFailed,
      SUM(CASE WHEN status = 'UPLOAD_FAILED' THEN 1 ELSE 0 END) as uploadFailed,
      SUM(CASE WHEN COALESCE(leaseUntil, 0) > 0 AND leaseUntil <= ? THEN 1 ELSE 0 END) as expiredLeases
    FROM manifests
  `).get(now) as any;

  const maxActiveBacklog = envNumber('QUEUE_MAX_ACTIVE_BACKLOG', envNumber('QUEUE_MAX_TOTAL_BACKLOG', 50));
  const maxExpiredLeases = envNumber('QUEUE_MAX_EXPIRED_LEASES', 0);

  const metrics = {
    total: safeNumber(row?.total),
    activeBacklog: 0,
    planned: safeNumber(row?.planned),
    generating: safeNumber(row?.generating),
    generatedAsset: safeNumber(row?.generatedAsset),
    uploadingDom: safeNumber(row?.uploadingDom),
    scheduled: safeNumber(row?.scheduled),
    publishVerifying: safeNumber(row?.publishVerifying),
    published: safeNumber(row?.published),
    generationFailed: safeNumber(row?.generationFailed),
    uploadFailed: safeNumber(row?.uploadFailed),
    expiredLeases: safeNumber(row?.expiredLeases),
  };
  metrics.activeBacklog =
    metrics.planned
    + metrics.generating
    + metrics.generatedAsset
    + metrics.uploadingDom
    + metrics.scheduled
    + metrics.publishVerifying;

  const reasons: string[] = [];
  if (!dbExists) reasons.push('db_missing');
  if (metrics.activeBacklog > maxActiveBacklog) reasons.push(`backlog_active_gt_${maxActiveBacklog}`);
  if (metrics.expiredLeases > maxExpiredLeases) reasons.push(`expired_leases_gt_${maxExpiredLeases}`);
  const ok = reasons.length === 0;
  const report: QueueHealthReport = {
    timestamp,
    ok,
    dbPath,
    reasons,
    metrics,
    thresholds: { maxActiveBacklog, maxExpiredLeases },
  };

  console.log(JSON.stringify(report, null, 2));
  if (!ok) process.exitCode = 2;
}

main();
