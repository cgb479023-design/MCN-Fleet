import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { DatabaseService } from '../server/services/databaseService';
import { ShortsMetadataContractService } from '../server/services/ShortsMetadataContractService';
import { VideoAssetQualityService, type VideoAssetQualityReport } from '../server/services/VideoAssetQualityService';

type CheckStatus = 'PASS' | 'WARN' | 'FAIL';

interface RuntimeCheck {
  key: string;
  status: CheckStatus;
  message: string;
  details?: Record<string, unknown>;
}

interface UploadRuntimePreflightReport {
  generatedAt: string;
  ready: boolean;
  checks: RuntimeCheck[];
}

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'upload-runtime-preflight');
const ACTIVE_UPLOAD_STATUSES = [
  'GENERATED_ASSET',
  'UPLOADING_DOM',
  'SCHEDULED',
  'PUBLISH_VERIFYING',
  'PUBLISHED',
  'UPLOAD_CONFIRMED',
  'STUDIO_PROCESSING',
];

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

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function probeFfprobe(): RuntimeCheck {
  const strictRequired = String(process.env.REQUIRE_STRICT_VIDEO_PROBE || '').toLowerCase() === 'true';
  const ffprobe = VideoAssetQualityService.resolveFfprobePath();
  const result = spawnSync(ffprobe, ['-version'], { encoding: 'utf8', timeout: 10_000 });
  const available = result.status === 0;

  if (!available && strictRequired) {
    return {
      key: 'ffprobe',
      status: 'FAIL',
      message: 'Strict video probe is required but ffprobe is unavailable.',
      details: { ffprobe, strictRequired, error: result.error?.message || result.stderr?.slice(0, 300) || null },
    };
  }

  return {
    key: 'ffprobe',
    status: available ? 'PASS' : 'WARN',
    message: available
      ? 'ffprobe is available for 9:16 and duration verification.'
      : 'ffprobe is unavailable; quality gate will fail open unless REQUIRE_STRICT_VIDEO_PROBE=true.',
    details: { ffprobe, strictRequired },
  };
}

function inspectGeneratedAssets(limit = 20, manifestId?: string): RuntimeCheck {
  const db = DatabaseService.getInstance();
  const rows = manifestId
    ? db.prepare(`
        SELECT id, localVideoPath, status
        FROM manifests
        WHERE id = ?
      `).all(manifestId) as Array<{ id: string; localVideoPath: string | null; status: string }>
    : db.prepare(`
        SELECT id, localVideoPath, status
        FROM manifests
        WHERE status = 'GENERATED_ASSET'
          AND localVideoPath IS NOT NULL
          AND localVideoPath != ''
        ORDER BY updatedAt DESC
        LIMIT ?
      `).all(limit) as Array<{ id: string; localVideoPath: string | null; status: string }>;

  if (manifestId && rows.length === 0) {
    return {
      key: 'generated_asset_quality',
      status: 'FAIL',
      message: `Target manifest was not found: ${manifestId}.`,
    };
  }

  const missingAssetRows = rows.filter(row => !row.localVideoPath || !fs.existsSync(row.localVideoPath));
  if (missingAssetRows.length > 0) {
    return {
      key: 'generated_asset_quality',
      status: 'FAIL',
      message: `${missingAssetRows.length} target/generated manifest(s) have no readable local asset.`,
      details: { missing: missingAssetRows.map(row => ({ id: row.id, status: row.status, localVideoPath: row.localVideoPath })) },
    };
  }

  const reports = rows.map((row) => ({
    id: row.id,
    status: row.status,
    quality: VideoAssetQualityService.inspect(String(row.localVideoPath)),
  }));
  const failed = reports.filter((row) => row.quality.status !== 'PASSED');

  return {
    key: 'generated_asset_quality',
    status: failed.length ? 'FAIL' : 'PASS',
    message: failed.length
      ? `${failed.length} generated asset(s) fail the upload quality gate.`
      : `${reports.length} generated asset(s) checked without quality failures.`,
    details: {
      checked: reports.length,
      failed: failed.map((row) => ({
        id: row.id,
        reasons: row.quality.reasons,
        probeStatus: row.quality.probeStatus,
      })),
    },
  };
}

function detectDuplicateActiveAssets(): RuntimeCheck {
  const db = DatabaseService.getInstance();
  const rows = db.prepare(`
    SELECT assetHash, COUNT(*) AS count, GROUP_CONCAT(id) AS ids
    FROM manifests
    WHERE assetHash IS NOT NULL
      AND assetHash != ''
      AND status IN (${ACTIVE_UPLOAD_STATUSES.map(() => '?').join(',')})
    GROUP BY assetHash
    HAVING COUNT(*) > 1
    ORDER BY COUNT(*) DESC
    LIMIT 20
  `).all(...ACTIVE_UPLOAD_STATUSES) as Array<{ assetHash: string; count: number; ids: string }>;

  return {
    key: 'duplicate_active_assets',
    status: rows.length ? 'FAIL' : 'PASS',
    message: rows.length
      ? `${rows.length} active asset hash collision(s) detected.`
      : 'No active duplicate asset hashes detected.',
    details: { duplicates: rows },
  };
}

function inspectMetadataState(manifestId?: string): RuntimeCheck {
  const db = DatabaseService.getInstance();
  if (manifestId) {
    const row = db.prepare('SELECT * FROM manifests WHERE id = ?').get(manifestId) as Record<string, unknown> | undefined;
    if (!row) {
      return {
        key: 'metadata_contracts',
        status: 'FAIL',
        message: `Target manifest was not found: ${manifestId}.`,
      };
    }
    const validation = ShortsMetadataContractService.validate(row);
    return {
      key: 'metadata_contracts',
      status: validation.passed ? 'PASS' : 'FAIL',
      message: validation.passed
        ? `Target manifest ${manifestId} passes the full Shorts metadata contract.`
        : `Target manifest ${manifestId} fails the Shorts metadata contract: ${validation.reasons.join(', ')}.`,
      details: {
        manifestId,
        reasons: validation.reasons,
        tags: validation.tags,
        playlists: validation.playlists,
      },
    };
  }

  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status != 'PUBLISHED' AND COALESCE(metadataContractStatus, '') = '' THEN 1 ELSE 0 END) AS unaudited,
      SUM(CASE WHEN status != 'PUBLISHED' AND metadataContractStatus = 'FAILED' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status != 'PUBLISHED' AND errorCategory = 'METADATA_CONTRACT' THEN 1 ELSE 0 END) AS blocked
    FROM manifests
  `).get() as { unaudited: number | null; failed: number | null; blocked: number | null };

  const unaudited = Number(row.unaudited || 0);
  const failed = Number(row.failed || 0);
  const blocked = Number(row.blocked || 0);
  const status: CheckStatus = blocked || failed ? 'FAIL' : unaudited ? 'WARN' : 'PASS';

  return {
    key: 'metadata_contracts',
    status,
    message: status === 'PASS'
      ? 'All non-published manifests have classified metadata contract state.'
      : `Metadata contracts need attention: unaudited=${unaudited}, failed=${failed}, blocked=${blocked}.`,
    details: { unaudited, failed, blocked },
  };
}

function inspectUploadBacklog(manifestId?: string): RuntimeCheck {
  const db = DatabaseService.getInstance();
  const prefix = String(process.env.E2E_ONLY_MANIFEST_PREFIX ?? '').trim();
  const filter = manifestId ? 'id = ?' : prefix ? 'id LIKE ?' : '';
  const filterValue = manifestId ? manifestId : prefix ? `${prefix}%` : '';
  const filterSql = filter ? `WHERE ${filter}` : '';
  const args = filter ? [filterValue] : [];
  const now = Date.now();

  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'UPLOADING_DOM' THEN 1 ELSE 0 END) AS uploading,
      SUM(CASE WHEN status = 'UPLOAD_FAILED' AND COALESCE(nextRetryAt, 0) <= ? THEN 1 ELSE 0 END) AS retryDue,
      SUM(CASE WHEN errorCategory = 'AUTH_REQUIRED' AND status != 'PUBLISHED' THEN 1 ELSE 0 END) AS authRequired,
      SUM(CASE WHEN (assetQualityStatus = 'FAILED' OR errorCategory = 'QUALITY_GATE') AND status != 'PUBLISHED' THEN 1 ELSE 0 END) AS qualityBlocked
    FROM manifests
    ${filterSql}
  `).get(now, ...args) as { uploading: number | null; retryDue: number | null; authRequired: number | null; qualityBlocked: number | null };

  const authRequired = Number(row.authRequired || 0);
  const qualityBlocked = Number(row.qualityBlocked || 0);
  const status: CheckStatus = authRequired || qualityBlocked ? 'FAIL' : 'PASS';

  return {
    key: 'upload_backlog',
    status,
    message: status === 'PASS'
      ? 'Upload backlog has no auth or quality blockers.'
      : `Upload blockers detected: authRequired=${authRequired}, qualityBlocked=${qualityBlocked}.`,
    details: {
      uploading: Number(row.uploading || 0),
      retryDue: Number(row.retryDue || 0),
      authRequired,
      qualityBlocked,
      filter: filter ? (manifestId ? `id=${manifestId}` : `prefix=${prefix}`) : 'none',
    },
  };
}

function summarizeReport(checks: RuntimeCheck[]): UploadRuntimePreflightReport {
  return {
    generatedAt: new Date().toISOString(),
    ready: checks.every((check) => check.status !== 'FAIL'),
    checks,
  };
}

function printCheck(check: RuntimeCheck): void {
  console.log(`[UPLOAD-PREFLIGHT] ${check.key}: ${check.status} ${check.message}`);
}

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);
  const manifestId = argValue('manifest') || argValue('id') || positionalManifestId();
  const checks = [
    probeFfprobe(),
    inspectGeneratedAssets(20, manifestId),
    detectDuplicateActiveAssets(),
    inspectMetadataState(manifestId),
    inspectUploadBacklog(manifestId),
  ];
  const report = summarizeReport(checks);
  const reportPath = path.join(ARTIFACT_DIR, `upload_runtime_preflight_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  checks.forEach(printCheck);
  console.log(`[UPLOAD-PREFLIGHT] ready=${report.ready}`);
  console.log(`[UPLOAD-PREFLIGHT] report=${reportPath}`);
  if (!report.ready) process.exitCode = 2;
}

main().catch((error) => {
  console.error(`[UPLOAD-PREFLIGHT] failed: ${error.message}`);
  process.exit(1);
});
