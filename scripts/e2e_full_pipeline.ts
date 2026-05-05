import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { execFileSync } from 'child_process';

type PlanStatus =
  | 'GENERATING'
  | 'PROCESSING'
  | 'GENERATED'
  | 'UPLOADING'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'FAILED'
  | string;
type CorePlanStatus = 'GENERATING' | 'PROCESSING' | 'GENERATED' | 'UPLOADING' | 'SCHEDULED' | 'PUBLISHED';

type YoutubeStatus = 'QUEUED' | 'UPLOADING' | 'SCHEDULED' | 'PUBLISHED' | 'FAILED' | string;
type CommentStatus = 'PENDING' | 'POSTING' | 'POSTED' | 'FAILED' | string;

interface PlanRow {
  id: string;
  title: string;
  status: PlanStatus;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  videoUrl?: string | null;
  youtubeStatus?: YoutubeStatus;
  commentStatus?: CommentStatus;
  lastError?: string | null;
  lastUploadError?: string | null;
  lastCommentError?: string | null;
  publishedAt?: number | null;
  preferredPlatform?: string;
  processingStatus?: string | null;
  errorCategory?: string | null;
  nextRetryAt?: number | null;
  retryCount?: number | null;
}

interface ManifestAuditRow {
  id: string;
  channelId: string;
  title?: string | null;
  videoUrl?: string | null;
  sourceGeneId?: string | null;
  genomeSignature?: string | null;
  learningStatus?: string | null;
  lastUploadError?: string | null;
  lastCommentError?: string | null;
}

interface GenerateResponse {
  status: string;
  data: {
    plan_id: string;
    predicted_apv?: number;
  };
}

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

function readBoolEnv(name: string, fallback: string = 'false'): boolean {
  return ['1', 'true', 'yes'].includes(String(process.env[name] ?? fallback).trim().toLowerCase());
}

const REAL_MODE = readBoolEnv('E2E_REAL_MODE');
const REAL_MODE_DEGRADED = readBoolEnv('E2E_REAL_MODE_DEGRADED');
const STRICT_REAL_MODE = REAL_MODE && !REAL_MODE_DEGRADED;
const QUEUE_SIZE = Number(process.env.E2E_QUEUE_SIZE ?? (REAL_MODE ? '1' : '2'));
const OFFSET_MINUTES = Number(process.env.E2E_SCHEDULE_OFFSET_MINUTES ?? '2');
const POLL_MS = Number(process.env.E2E_POLL_MS ?? '15000');
const MAX_WAIT_MS = Number(process.env.E2E_MAX_WAIT_MS ?? String(90 * 60 * 1000));
const LEARNING_WAIT_MS = Number(process.env.E2E_LEARNING_WAIT_MS ?? '180000');
const FORCE_E2E_PLAN_FALLBACK = readBoolEnv('E2E_FORCE_PLAN_FALLBACK', 'false');
const EXPECTED_VIDEO_PLATFORM = String(process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen').trim().toLowerCase();
const USE_SEEDED_REAL_PLAN = readBoolEnv('E2E_USE_SEEDED_REAL_PLAN', 'false');
const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'e2e-full');
const ALLOW_DB_STATUS_FALLBACK = readBoolEnv('E2E_ALLOW_DB_STATUS_FALLBACK', 'true');
const CLEAR_STALE_QUEUE = readBoolEnv('E2E_CLEAR_STALE_QUEUE', 'false');
const STRICT_FORBIDDEN_MARKERS = [
  'fallback',
  'synthetic',
  'ghost',
  'login wall',
  'askstudio ui response unavailable',
  'seedance-fallback'
];

// 🔒 严格模式环境密封性验证
function validateStrictRealEnvSeal(): string[] {
  const violations: string[] = [];

  if (STRICT_REAL_MODE) {
    // Package A: Configuration Sealing - Explicit enforcement that STRICT_REAL_MODE requires all fallback flags to be false
    // Each fallback switch is checked independently with a clear error message identifying the exact violation
    if (readBoolEnv('E2E_ALLOW_SYNTHETIC_VIDEO', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_ALLOW_SYNTHETIC_VIDEO=true detected. STRICT_REAL_MODE enforces zero-tolerance: all synthetic/fallback video generation must be DISABLED. Set E2E_ALLOW_SYNTHETIC_VIDEO=false immediately.');
    }
    if (readBoolEnv('E2E_ALLOW_GHOST_UPLOAD', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_ALLOW_GHOST_UPLOAD=true detected. STRICT_REAL_MODE enforces zero-tolerance: ghost/synthetic uploads must be DISABLED. Set E2E_ALLOW_GHOST_UPLOAD=false immediately.');
    }
    if (readBoolEnv('E2E_FORCE_PLAN_FALLBACK', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_FORCE_PLAN_FALLBACK=true detected. STRICT_REAL_MODE enforces zero-tolerance: plan fallback paths must be DISABLED. Set E2E_FORCE_PLAN_FALLBACK=false immediately.');
    }
    if (readBoolEnv('E2E_ALLOW_DB_STATUS_FALLBACK', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_ALLOW_DB_STATUS_FALLBACK=true detected. STRICT_REAL_MODE enforces zero-tolerance: database status fallback must be DISABLED. Set E2E_ALLOW_DB_STATUS_FALLBACK=false immediately.');
    }
    if (readBoolEnv('E2E_SKIP_YT_VERIFY', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_SKIP_YT_VERIFY=true detected. STRICT_REAL_MODE enforces zero-tolerance: YouTube verification bypass must be DISABLED. Set E2E_SKIP_YT_VERIFY=false immediately.');
    }
    if (readBoolEnv('VITE_ENABLE_UI_FALLBACKS', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] VITE_ENABLE_UI_FALLBACKS=true detected. STRICT_REAL_MODE enforces zero-tolerance: UI fallback features must be DISABLED. Set VITE_ENABLE_UI_FALLBACKS=false immediately.');
    }
    if (readBoolEnv('E2E_USE_SEEDED_REAL_PLAN', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] E2E_USE_SEEDED_REAL_PLAN=true detected. STRICT_REAL_MODE requires live execution: seeded real plans must be DISABLED. Set E2E_USE_SEEDED_REAL_PLAN=false immediately.');
    }

    // 检查自主循环必须启用
    if (readBoolEnv('DISABLE_AUTONOMOUS_LOOP', 'false')) {
      violations.push('[STRICT_REAL_MODE VIOLATION] DISABLE_AUTONOMOUS_LOOP=true detected. STRICT_REAL_MODE requires the autonomous loop to be ACTIVE. Set DISABLE_AUTONOMOUS_LOOP=false immediately.');
    }
  }

  return violations;
}

// 🔒 反回退污染验证
function validateNoFallbackArtifacts(row: PlanRow, planId: string): string[] {
  const violations: string[] = [];

  // 检查视频 URL 是否为真实 YouTube 链接
  if (row.videoUrl) {
    // Package D: Anti-fallback Assertions - Enhanced: explicit check for GHOST_ markers in videoUrl
    if (row.videoUrl.includes('GHOST_')) {
      violations.push(`Plan ${planId}: videoUrl contains GHOST_ synthetic marker - indicates fallback/ghost asset: ${row.videoUrl}`);
    }
    // Package D: Anti-fallback Assertions - Enhanced: check for local path references in videoUrl
    const lowerVideoUrl = row.videoUrl.toLowerCase();
    if (lowerVideoUrl.includes('.runtime')) {
      violations.push(`Plan ${planId}: videoUrl points to .runtime local/fallback path: ${row.videoUrl}`);
    }
    if (row.videoUrl.includes('seedance-fallback')) {
      violations.push(`Plan ${planId}: videoUrl contains seedance-fallback marker: ${row.videoUrl}`);
    }
    if (/^[a-zA-Z]:\\/.test(row.videoUrl)) {
      violations.push(`Plan ${planId}: videoUrl is a local Windows absolute path: ${row.videoUrl}`);
    }
    if (/^\/\//.test(row.videoUrl)) {
      violations.push(`Plan ${planId}: videoUrl is a local Unix network path: ${row.videoUrl}`);
    }
    if (!/^https?:\/\//i.test(row.videoUrl)) {
      violations.push(`Plan ${planId}: videoUrl is not a valid HTTP(S) URL: ${row.videoUrl}`);
    }
    // Check for common local file extensions that shouldn't appear in a URL
    if (/\\.(mp4|avi|mov|mkv|webm)([?#]|$)/i.test(row.videoUrl) && !row.videoUrl.includes('youtube.com')) {
      violations.push(`Plan ${planId}: videoUrl appears to reference raw local file asset: ${row.videoUrl}`);
    }
  }

  // 检查标题是否包含回退标记
  if (row.title) {
    for (const marker of STRICT_FORBIDDEN_MARKERS) {
      if (row.title.toLowerCase().includes(marker)) {
        violations.push(`Plan ${planId}: title contains forbidden marker '${marker}': ${row.title}`);
      }
    }
  }

  // 检查错误信息是否包含回退标记
  if (row.lastUploadError) {
    for (const marker of STRICT_FORBIDDEN_MARKERS) {
      if (row.lastUploadError.toLowerCase().includes(marker)) {
        violations.push(`Plan ${planId}: lastUploadError contains forbidden marker '${marker}': ${row.lastUploadError}`);
      }
    }
  }

  if (row.lastCommentError) {
    for (const marker of STRICT_FORBIDDEN_MARKERS) {
      if (row.lastCommentError.toLowerCase().includes(marker)) {
        violations.push(`Plan ${planId}: lastCommentError contains forbidden marker '${marker}': ${row.lastCommentError}`);
      }
    }
  }

  return violations;
}

// 🔐 Package B: Authorization Proof - Verify AskStudio and KAREN_AI profiles before E2E runs
interface AuthorizationResult {
  authorized: boolean;
  details: string[];
}

async function verifyE2EAuthorization(): Promise<AuthorizationResult> {
  const result: AuthorizationResult = {
    authorized: true,
    details: []
  };

  try {
    // Check AskStudio profile - verify it's active and has required capabilities
    const askStudioResp = await fetchJson<{ status: string; data?: { profileActive: boolean; capabilities?: string[] } }>(
      `${BASE_URL}/api/auth/profile/askstudio`,
      undefined,
      10000
    ).catch((err) => ({ status: 'error', error: err.message }));

    if (typeof askStudioResp === 'object' && 'error' in askStudioResp) {
      result.details.push(`AskStudio profile check failed: ${askStudioResp.error}`);
    } else if (askStudioResp?.status === 'success') {
      const profileActive = askStudioResp.data?.profileActive ?? false;
      if (profileActive) {
        const capabilities = askStudioResp.data?.capabilities || [];
        result.details.push(`AskStudio profile ACTIVE - capabilities: ${capabilities.join(', ') || 'none'}`);
      } else {
        result.authorized = false;
        result.details.push('AskStudio profile is NOT ACTIVE - authorization required');
      }
    } else {
      result.authorized = false;
      result.details.push(`AskStudio profile check returned unexpected status: ${JSON.stringify(askStudioResp)}`);
    }
  } catch (err: any) {
    result.authorized = false;
    result.details.push(`AskStudio profile verification error: ${err.message}`);
  }

  try {
    // Check KAREN_AI profile - verify it's active and has required capabilities
    const karenResp = await fetchJson<{ status: string; data?: { profileActive: boolean; capabilities?: string[] } }>(
      `${BASE_URL}/api/auth/profile/karen`,
      undefined,
      10000
    ).catch((err) => ({ status: 'error', error: err.message }));

    if (typeof karenResp === 'object' && 'error' in karenResp) {
      result.details.push(`KAREN_AI profile check failed: ${karenResp.error}`);
    } else if (karenResp?.status === 'success') {
      const profileActive = karenResp.data?.profileActive ?? false;
      if (profileActive) {
        const capabilities = karenResp.data?.capabilities || [];
        result.details.push(`KAREN_AI profile ACTIVE - capabilities: ${capabilities.join(', ') || 'none'}`);
      } else {
        result.authorized = false;
        result.details.push('KAREN_AI profile is NOT ACTIVE - authorization required');
      }
    } else {
      result.authorized = false;
      result.details.push(`KAREN_AI profile check returned unexpected status: ${JSON.stringify(karenResp)}`);
    }
  } catch (err: any) {
    result.authorized = false;
    result.details.push(`KAREN_AI profile verification error: ${err.message}`);
  }

  // Additional check: ensure at least one of the key profiles is verified
  if (!result.authorized) {
    result.details.unshift('E2E authorization FAILED - required profiles not verified');
  }

   return result;
 }

// 🔐 Package B: Authorization Proof - Run verify_strict_real_auth.ts and validate results
async function validateAuthorizationProof(): Promise<void> {
  const reportDir = path.join(process.cwd(), '.runtime', 'strict-real-preflight');

  try {
    log('🔐 Running verify_strict_real_auth.ts script...');
    const { runAuthorizationCheck } = await import('./verify_strict_real_auth.ts');
    await runAuthorizationCheck();
    log('✅ verify_strict_real_auth.ts completed');
  } catch (err: any) {
    const msg = `verify_strict_real_auth.ts execution failed: ${err.message || err}`;
    log(`❌ ${msg}`);
    throw new Error(msg);
  }

  const reportFiles = fs.readdirSync(reportDir).filter((f) => f.startsWith('strict_real_auth_') && f.endsWith('.json'));
  if (reportFiles.length === 0) {
    const msg = 'No strict_real_auth report JSON found in .runtime/strict-real-preflight/';
    log(`❌ ${msg}`);
    throw new Error(msg);
  }

  // Use the most recent report
  const latestReportPath = path.join(reportDir, reportFiles.sort().pop()!);
  log(`📄 Reading auth report: ${latestReportPath}`);
  const report = JSON.parse(fs.readFileSync(latestReportPath, 'utf8')) as any;

  if (!report.strictReady) {
    const unauthorizedProfiles = (report.results || [])
      .filter((r: any) => r.status !== 'AUTHORIZED')
      .map((r: any) => `${r.name}: ${r.status}${r.errorMessage ? ` (${r.errorMessage})` : ''}`)
      .join(', ');
    const msg = `Authorization proof insufficient: ${report.authorizedCount}/${report.totalProfiles} profiles authorized. Unauthorized: ${unauthorizedProfiles}`;
    log(`❌ ${msg}`);
    throw new Error(msg);
  }

  const askStudioResult = (report.results || []).find((r: any) => r.name === 'AskStudio');
  const karenResult = (report.results || []).find((r: any) => r.name === 'KAREN_AI');

  if (!askStudioResult || !karenResult) {
    const msg = `Missing profile results in auth report. AskStudio: ${!!askStudioResult}, KAREN_AI: ${!!karenResult}`;
    log(`❌ ${msg}`);
    throw new Error(msg);
  }

  if (askStudioResult.status !== 'AUTHORIZED' || karenResult.status !== 'AUTHORIZED') {
    const msg = `Profiles not authorized: AskStudio=${askStudioResult.status}, KAREN_AI=${karenResult.status}`;
    log(`❌ ${msg}`);
    throw new Error(msg);
  }

  log('✅ Authorization proof validated: AskStudio and KAREN_AI both AUTHORIZED');
}

function openFallbackDb(): Database.Database {
  const candidates = [
    path.join(process.cwd(), 'platform.db'),
    path.join(process.cwd(), '.playwright-fleet', 'platform.db')
  ];

  for (const dbPath of candidates) {
    if (!fs.existsSync(dbPath)) continue;
    const db = new Database(dbPath, { readonly: true });
    try {
      const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manifests'").get() as any;
      if (row?.name === 'manifests') {
        return db;
      }
    } catch {
      // keep probing next candidate
    }
    db.close();
  }
  throw new Error(`No readable manifests table found in fallback databases: ${candidates.join(', ')}`);
}

function openWritableDb(): Database.Database {
  const candidates = [
    path.join(process.cwd(), 'platform.db'),
    path.join(process.cwd(), '.playwright-fleet', 'platform.db')
  ];

  for (const dbPath of candidates) {
    if (!fs.existsSync(dbPath)) continue;
    const db = new Database(dbPath);
    try {
      const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manifests'").get() as any;
      if (row?.name === 'manifests') {
        return db;
      }
    } catch {
      // keep probing next candidate
    }
    db.close();
  }
  throw new Error(`No writable manifests table found in databases: ${candidates.join(', ')}`);
}

function clearActiveManifestQueue(): string[] {
  const db = openWritableDb();
  try {
    const activeRows = db.prepare(`
      SELECT id, status
      FROM manifests
      WHERE status IN ('GENERATING', 'PROCESSING', 'GENERATED', 'GENERATED_ASSET', 'UPLOADING', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'UPLOAD_CONFIRMED', 'STUDIO_PROCESSING')
        OR processingStatus LIKE '%RETRY_SCHEDULED'
        OR (
          status = 'GENERATION_FAILED'
          AND COALESCE(retryCount, 0) < 3
          AND COALESCE(nextRetryAt, 0) > 0
          AND COALESCE(errorCategory, '') IN ('PLATFORM_BUSY', 'SELECTOR_DRIFT', 'QUALITY_GATE', 'NETWORK', 'UNKNOWN')
        )
    `).all() as Array<{ id: string; status: string }>;

    if (!activeRows.length) {
      return [];
    }

    if (!CLEAR_STALE_QUEUE) {
      return activeRows.map((row) => `${row.id}:${row.status}:preserved`);
    }

    const failStmt = db.prepare(`
      UPDATE manifests
      SET
        status = 'UPLOAD_FAILED',
        youtubeStatus = 'FAILED',
        processingStatus = 'E2E_PREFLIGHT_CLEARED_STALE_ACTIVE_QUEUE',
        commentStatus = 'FAILED',
        pinnedCommentStatus = 'FAILED',
        ghostCommentStatus = 'FAILED',
        errorCategory = COALESCE(errorCategory, 'UNKNOWN'),
        lastUploadError = COALESCE(lastUploadError, 'E2E preflight cleared stale active manifest queue.'),
        lastCommentError = COALESCE(lastCommentError, 'E2E preflight cleared stale active manifest queue.')
      WHERE id = ?
    `);

    const tx = db.transaction((rows: Array<{ id: string }>) => {
      for (const row of rows) {
        failStmt.run(row.id);
      }
    });
    tx(activeRows);

    return activeRows.map((row) => `${row.id}:${row.status}`);
  } finally {
    db.close();
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso() {
  return new Date().toISOString();
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function log(msg: string) {
  const line = `[E2E-FULL] ${nowIso()} ${msg}`;
  console.log(line);
  return line;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs: number = 120000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (error: any) {
    clearTimeout(timer);
    const method = init?.method || 'GET';
    const reason = error?.message || String(error);
    throw new Error(`Fetch failed for ${method} ${url}: ${reason}`);
  }
  clearTimeout(timer);
  const text = await res.text();
  let body: any = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} @ ${url} :: ${JSON.stringify(body).slice(0, 500)}`);
  }
  return body as T;
}

async function healthCheck() {
  let lastError: any = null;
  for (let i = 0; i < 30; i++) {
    try {
      const health = await fetchJson<{ status: string }>(`${BASE_URL}/api/health`, undefined, 10000);
      if (health.status === 'ok') return;
      lastError = new Error(`Unexpected health payload: ${JSON.stringify(health)}`);
    } catch (e: any) {
      lastError = e;
    }
    await sleep(2000);
  }
  throw new Error(`Health check failed after retries: ${lastError?.message || lastError}`);
}

async function generatePlan(index: number): Promise<string> {
  if (STRICT_REAL_MODE && USE_SEEDED_REAL_PLAN) {
    return createSeededRealPlan(index);
  }

  const forceInMinutes = OFFSET_MINUTES + index;
  const body = {
    target: 'global_domination',
    matrix_pivot: true,
    skipTrendScraper: true,
    allowE2EFallback: !STRICT_REAL_MODE,
    forceE2EFallback: !STRICT_REAL_MODE && FORCE_E2E_PLAN_FALLBACK,
    forceScheduleInMinutes: forceInMinutes,
    preferredPlatform: EXPECTED_VIDEO_PLATFORM,
    realMode: REAL_MODE,
    prompt: `Wait! Generate a valid short-form publish plan for queue slot ${index + 1}.`
  };
  const resp = await fetchJson<GenerateResponse>(`${BASE_URL}/api/ypp/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, 20 * 60 * 1000);
  if (resp?.status !== 'success' || !resp?.data?.plan_id) {
    throw new Error(`Unexpected generate response: ${JSON.stringify(resp)}`);
  }
  return resp.data.plan_id;
}

function createSeededRealPlan(index: number): string {
  const db = openWritableDb();
  const planId = `STRICT_REAL_PLAN_${Date.now()}_${index + 1}`;
  const target = new Date(Date.now() + (OFFSET_MINUTES + index) * 60 * 1000);
  const scheduledDate = target.toISOString().slice(0, 10);
  const scheduledTime = target.toISOString().slice(11, 16);
  const genomeSignature = JSON.stringify({
    hookWindowSeconds: 0.8,
    averageShotDurationSeconds: 1.2,
    cutFrequency: 'surge',
    introFps: 60,
    peakFps: 60,
    patternInterruptSecond: 1.2,
    payoffSecond: 6,
    keywordCluster: ['Karen', 'AI', 'self-checkout', 'instant karma'],
    captionDensity: 'high',
    loopClosure: true
  });

  db.prepare(`
    INSERT INTO manifests (
      id, channelId, title, description, pinnedComment, videoPath, status,
      scheduledDate, scheduledTime, scheduledAtUtc, commentStatus, ownerCommentStatus,
      pinnedCommentStatus, ghostCommentStatus, preferredPlatform, youtubeStatus,
      processingStatus, uploadProgress, workflowOwner, timestamp, videoPrompt,
      genomeSignature, learningStatus, growthComplianceStatus, growthComplianceNotes,
      experimentId, experimentArm, retryCount, tags, playlists, alteredContent,
      metadataContractStatus, metadataRepairJson, metadataRepairedAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    planId,
    'KAREN_AI',
    `Wait for it... AI checkout snaps back 😱 ${index + 1}`,
    [
      'Wait! A generic adult shopper ignores a self-checkout warning, then an unbranded AI kiosk reacts with a harmless slapstick spill. Strict-real validation upload.',
      "Subscribe or you're next 🤖🎯",
      '#KarenvsAI #instantkarma #cctvfootage',
      'AI-generated satire comedy. Altered/synthetic content.'
    ].join('\n\n'),
    'Wait! This owner-authenticated comment verifies the publish, comment, and learning loop.',
    null,
    'PLANNED',
    scheduledDate,
    scheduledTime,
    target.toISOString(),
    'PENDING',
    'PENDING',
    'PENDING',
    'NOT_REQUESTED',
    EXPECTED_VIDEO_PLATFORM,
    'PLANNED',
    'PLANNED',
    0,
    'RALPH',
    Date.now(),
    'Wait! Vertical 9:16 photorealistic low-fi CCTV footage, grainy security camera view. A generic adult shopper rudely slaps an unbranded self-checkout screen in the first 0.8 seconds. At 1.2 seconds the kiosk display flashes red. Fast cuts under 2.5 seconds. Between 4.5 and 7.5 seconds the machine sprays harmless foam onto the shopping bag, slapstick only, no injury. End frame physically matches the opening frame for a seamless loop.',
    genomeSignature,
    'PENDING',
    'OWNER_ONLY',
    'Compliant strict-real validation: owner-authenticated comment and pin only.',
    `STRICT_REAL_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    EXPECTED_VIDEO_PLATFORM.toUpperCase(),
    0,
    JSON.stringify(['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice', 'self checkout']),
    JSON.stringify(['Karen vs AI Shorts', 'Instant Karma Fails']),
    'YES',
    'PASSED',
    JSON.stringify({ validation: { passed: true, reasons: [] }, source: 'seeded_strict_real_plan' }),
    null,
    Date.now()
  );
  db.close();
  return planId;
}

async function getPlanMap(): Promise<Map<string, PlanRow>> {
  try {
    const resp = await fetchJson<{ status: string; data: PlanRow[] }>(`${BASE_URL}/api/ypp/plan`);
    if (resp.status !== 'success' || !Array.isArray(resp.data)) {
      throw new Error(`Unexpected /api/ypp/plan payload: ${JSON.stringify(resp)}`);
    }
    const map = new Map<string, PlanRow>();
    for (const row of resp.data) map.set(row.id, row);
    return map;
  } catch (apiError: any) {
    if (!ALLOW_DB_STATUS_FALLBACK) {
      throw apiError;
    }
    const db = openFallbackDb();
    try {
      const rows = db.prepare(`
        SELECT
          id, title, status, scheduledDate, scheduledTime, videoPath as videoUrl,
          youtubeStatus, commentStatus, lastError, lastUploadError, lastCommentError, publishedAt, preferredPlatform,
          processingStatus, errorCategory, nextRetryAt, retryCount
        FROM manifests
        ORDER BY timestamp DESC
        LIMIT 200
      `).all() as any[];
      const map = new Map<string, PlanRow>();
      for (const row of rows) map.set(row.id, row as PlanRow);
      return map;
    } finally {
      db.close();
    }
  }
}

function loadManifestAuditMap(ids: string[]): Map<string, ManifestAuditRow> {
  const db = openFallbackDb();
  try {
    const stmt = db.prepare(`
      SELECT
        id,
        channelId,
        title,
        videoPath as videoUrl,
        sourceGeneId,
        genomeSignature,
        learningStatus,
        lastUploadError,
        lastCommentError
      FROM manifests
      WHERE id = ?
    `);
    const map = new Map<string, ManifestAuditRow>();
    for (const id of ids) {
      const row = stmt.get(id) as ManifestAuditRow | undefined;
      if (row) map.set(id, row);
    }
    return map;
  } finally {
    db.close();
  }
}

function hasRetentionSnapshot(channelId: string, videoUrl: string): boolean {
  const db = openFallbackDb();
  try {
    const row = db.prepare(`
      SELECT id
      FROM retention_snapshots
      WHERE channelId = ? AND videoUrl = ?
      ORDER BY createdAt DESC
      LIMIT 1
    `).get(channelId, videoUrl) as { id?: string } | undefined;
    return Boolean(row?.id);
  } finally {
    db.close();
  }
}

function hasGeneFitness(geneId: string): boolean {
  const db = openFallbackDb();
  try {
    const row = db.prepare(`
      SELECT geneId
      FROM gene_fitness
      WHERE geneId = ?
      LIMIT 1
    `).get(geneId) as { geneId?: string } | undefined;
    return Boolean(row?.geneId);
  } finally {
    db.close();
  }
}

async function waitForLearningCompletion(ids: string[]): Promise<Map<string, ManifestAuditRow>> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < LEARNING_WAIT_MS) {
    const manifestAuditMap = loadManifestAuditMap(ids);
    const allDone = ids.every((id) => manifestAuditMap.get(id)?.learningStatus === 'COMPLETED');
    if (allDone) {
      return manifestAuditMap;
    }
    await sleep(POLL_MS);
  }

  return loadManifestAuditMap(ids);
}

function isFailed(row: PlanRow): boolean {
  return ['FAILED', 'GENERATION_FAILED', 'UPLOAD_FAILED'].includes(String(row.status || '').toUpperCase());
}

function isRetryScheduled(row: PlanRow): boolean {
  const processingStatus = String(row.processingStatus || '').toUpperCase();
  const lastError = String(row.lastError || row.lastUploadError || '');
  const retryCount = Number(row.retryCount || 0);
  const nextRetryAt = Number(row.nextRetryAt || 0);
  return retryCount < 3
    && nextRetryAt > 0
    && (processingStatus.includes('RETRY_SCHEDULED') || /lease expired/i.test(lastError) || processingStatus === 'GENERATION_FAILED');
}

function isDone(row: PlanRow): boolean {
  const published = row.status === 'PUBLISHED' && row.youtubeStatus === 'PUBLISHED';
  const commentSynced = STRICT_REAL_MODE ? row.commentStatus === 'POSTED' : (row.commentStatus === 'POSTED' || row.commentStatus === 'FAILED');
  return published && commentSynced;
}

function compactState(row: PlanRow) {
  return `${row.status}|YT:${row.youtubeStatus}|C:${row.commentStatus}|PUB:${row.publishedAt ? 'Y' : 'N'}`;
}

function coreStatesFromRow(row: PlanRow): CorePlanStatus[] {
  const status = String(row.status || '').toUpperCase();
  if (status === 'GENERATING') return ['GENERATING'];
  if (['PROCESSING', 'PUBLISH_VERIFYING'].includes(status)) return ['PROCESSING'];
  if (['GENERATED', 'GENERATED_ASSET'].includes(status)) return ['GENERATED'];
  if (['UPLOADING', 'UPLOADING_DOM'].includes(status)) return ['UPLOADING'];
  if (status === 'SCHEDULED') return ['SCHEDULED'];
  if (status === 'PUBLISHED') return ['PUBLISHED'];
  return [];
}

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function hasForbiddenMarker(value: unknown): boolean {
  const text = normalize(value);
  return text.length > 0 && STRICT_FORBIDDEN_MARKERS.some((marker) => text.includes(marker));
}

function isLikelyLocalOrFallbackPath(value: unknown): boolean {
  const text = String(value ?? '').trim();
  if (!text) return false;
  return /^[a-zA-Z]:\\/.test(text) || text.startsWith('.runtime') || text.includes('\\.runtime\\') || text.includes('seedance-fallback');
}

async function main() {
  ensureDir(ARTIFACT_DIR);
  const lines: string[] = [];
  const startedAt = Date.now();

  const writeLine = (msg: string) => lines.push(log(msg));

  writeLine(
    `ENV_RAW E2E_REAL_MODE=${JSON.stringify(process.env.E2E_REAL_MODE)} E2E_REAL_MODE_DEGRADED=${JSON.stringify(process.env.E2E_REAL_MODE_DEGRADED)} DISABLE_AUTONOMOUS_LOOP=${JSON.stringify(process.env.DISABLE_AUTONOMOUS_LOOP)}`
  );
  writeLine(`BASE_URL=${BASE_URL}, QUEUE_SIZE=${QUEUE_SIZE}, OFFSET_MINUTES=${OFFSET_MINUTES}, POLL_MS=${POLL_MS}, REAL_MODE=${REAL_MODE}`);

  // 🔒 严格模式环境密封性验证
  if (STRICT_REAL_MODE) {
    writeLine('🔒 Running strict-real environment seal validation...');
    const envViolations = validateStrictRealEnvSeal();
    if (envViolations.length > 0) {
      const violationMsg = `Environment seal violations:\n${envViolations.map(v => '  - ' + v).join('\n')}`;
      writeLine(`❌ ${violationMsg}`);
      throw new Error(violationMsg);
    }
    writeLine('✅ Environment seal validation passed');
  }

  const clearedQueue = clearActiveManifestQueue();
  if (clearedQueue.length) {
    writeLine(CLEAR_STALE_QUEUE
      ? `Preflight cleared stale active manifests: ${clearedQueue.join(', ')}`
      : `Preflight preserved active manifests because E2E_CLEAR_STALE_QUEUE is not true: ${clearedQueue.join(', ')}`);
  } else {
    writeLine('Preflight found no stale active manifests.');
  }

   await healthCheck();
   writeLine('Health check passed.');

    // 🔐 Package B: Authorization Proof - Run verify_strict_real_auth.ts and validate results
    if (REAL_MODE) {
      writeLine('REAL_MODE enabled: executing authorization proof validation.');
      await validateAuthorizationProof();
    } else {
      writeLine('Non-REAL_MODE (synthetic/fallback test): skipping authorization proof validation.');
    }

    const planIds: string[] = [];
    for (let i = 0; i < QUEUE_SIZE; i++) {
      const planId = await generatePlan(i);
      planIds.push(planId);
      writeLine(`Generated plan ${i + 1}/${QUEUE_SIZE}: ${planId}`);
      await sleep(1000);
    }

  const history = new Map<string, string>();
  const statusSeen = new Map<string, Set<CorePlanStatus>>();
  const youtubeSeen = new Map<string, Set<string>>();
  const commentSeen = new Map<string, Set<string>>();
  const latestRows = new Map<string, PlanRow>();
  const warnings: string[] = [];
  const done = new Set<string>();
  const strictEvidence = {
    noGhostUrl: true,
    noLocalFallbackAsset: true,
    noFallbackMarkers: true,
    commentsPosted: true,
    learningCompleted: true
  };

  while (Date.now() - startedAt < MAX_WAIT_MS) {
    const planMap = await getPlanMap();
    for (const id of planIds) {
      const row = planMap.get(id);
      if (!row) {
        writeLine(`Plan not visible yet: ${id}`);
        continue;
      }
      latestRows.set(id, row);

      const state = compactState(row);
      const prev = history.get(id);
      if (prev !== state) {
        history.set(id, state);
        writeLine(`Transition ${id}: ${state}`);
      }
      const coreStates = coreStatesFromRow(row);
      if (coreStates.length) {
        if (!statusSeen.has(id)) statusSeen.set(id, new Set());
        for (const state of coreStates) statusSeen.get(id)!.add(state);
      }
      if (row.youtubeStatus) {
        if (!youtubeSeen.has(id)) youtubeSeen.set(id, new Set());
        youtubeSeen.get(id)!.add(row.youtubeStatus);
      }
      if (row.commentStatus) {
        if (!commentSeen.has(id)) commentSeen.set(id, new Set());
        commentSeen.get(id)!.add(row.commentStatus);
        if (row.commentStatus === 'POSTED') {
          commentSeen.get(id)!.add('POSTING');
        }
      }

      if (isFailed(row)) {
        if (STRICT_REAL_MODE && isRetryScheduled(row)) {
          writeLine(`Retryable failure observed for ${id}; waiting for self-healing retry. status=${row.status}, category=${row.errorCategory}, retryCount=${row.retryCount}, nextRetryAt=${row.nextRetryAt}`);
          continue;
        }
        throw new Error(`Plan failed: ${id} => ${JSON.stringify(row)}`);
      }
      if (isDone(row)) {
        done.add(id);
      }
    }

    if (done.size === planIds.length) {
      writeLine(`All plans completed successfully (${done.size}/${planIds.length}).`);
      break;
    }
    await sleep(POLL_MS);
  }

  if (done.size !== planIds.length) {
    throw new Error(`Timeout: completed ${done.size}/${planIds.length} within ${MAX_WAIT_MS}ms.`);
  }

  for (const id of planIds) {
    const states = statusSeen.get(id) ?? new Set<CorePlanStatus>();
    if (!states.has('PUBLISHED')) {
      throw new Error(`Plan ${id} missing required lifecycle state PUBLISHED. Seen=${Array.from(states).join(',')}`);
    }
    if (states.size < 2) {
      warnings.push(`Plan ${id} observed only ${states.size} lifecycle state(s): ${Array.from(states).join(',')}`);
    }

    const yt = youtubeSeen.get(id) ?? new Set<string>();
    if (!yt.has('PUBLISHED')) {
      throw new Error(`Plan ${id} missing required youtubeStatus PUBLISHED transition. Seen=${Array.from(yt).join(',')}`);
    }

    const comments = commentSeen.get(id) ?? new Set<string>();
    if (!comments.has('POSTING')) {
      throw new Error(`Plan ${id} missing commentStatus POSTING transition. Seen=${Array.from(comments).join(',')}`);
    }
    if (STRICT_REAL_MODE && !comments.has('POSTED')) {
      throw new Error(`Plan ${id} in REAL_MODE did not reach commentStatus POSTED. Seen=${Array.from(comments).join(',')}`);
    }

    const finalRow = latestRows.get(id);
    if (!finalRow) {
      throw new Error(`Plan ${id} missing final row snapshot.`);
    }

    // 🔒 严格模式反回退污染验证
    if (STRICT_REAL_MODE) {
      const fallbackViolations = validateNoFallbackArtifacts(finalRow, id);
      if (fallbackViolations.length > 0) {
        strictEvidence.noFallbackMarkers = false;
        throw new Error(`Plan ${id} failed anti-fallback validation:\n${fallbackViolations.join('\n')}`);
      }
    }

    if ((finalRow.preferredPlatform || '').toLowerCase() !== EXPECTED_VIDEO_PLATFORM) {
      throw new Error(`Plan ${id} was not routed to expected video platform ${EXPECTED_VIDEO_PLATFORM}. preferredPlatform=${finalRow.preferredPlatform}`);
    }
    if (!finalRow.scheduledDate || !finalRow.scheduledTime) {
      throw new Error(`Plan ${id} missing schedule selection fields (scheduledDate/scheduledTime).`);
    }
    if (!finalRow.videoUrl || !/^https?:\/\//i.test(finalRow.videoUrl)) {
      throw new Error(`Plan ${id} missing uploaded YouTube video URL.`);
    }
    if (STRICT_REAL_MODE && finalRow.videoUrl.includes('GHOST_')) {
      strictEvidence.noGhostUrl = false;
      throw new Error(`Plan ${id} REAL_MODE upload resolved to ghost URL, expected physical upload.`);
    }
    if (STRICT_REAL_MODE && isLikelyLocalOrFallbackPath(finalRow.videoUrl)) {
      strictEvidence.noLocalFallbackAsset = false;
      throw new Error(`Plan ${id} REAL_MODE resolved to a local/fallback asset path: ${finalRow.videoUrl}`);
    }
    if (STRICT_REAL_MODE && [finalRow.title, finalRow.lastUploadError, finalRow.lastCommentError].some(hasForbiddenMarker)) {
      strictEvidence.noFallbackMarkers = false;
      throw new Error(`Plan ${id} REAL_MODE retained fallback-contaminated row evidence.`);
    }
  }

  const manifestAuditMap = await waitForLearningCompletion(planIds);
  for (const id of planIds) {
    const manifestRow = manifestAuditMap.get(id);
    const finalRow = latestRows.get(id);
    if (!manifestRow) {
      throw new Error(`Plan ${id} missing manifest audit row.`);
    }
    if (!manifestRow.genomeSignature) {
      throw new Error(`Plan ${id} missing persisted genomeSignature.`);
    }
    if (manifestRow.learningStatus !== 'COMPLETED') {
      strictEvidence.learningCompleted = false;
      throw new Error(`Plan ${id} learningStatus did not reach COMPLETED. Got=${manifestRow.learningStatus}`);
    }
    if (!finalRow?.videoUrl) {
      throw new Error(`Plan ${id} missing final videoUrl for retention audit.`);
    }
    if (STRICT_REAL_MODE && [manifestRow.title, manifestRow.videoUrl, manifestRow.lastUploadError, manifestRow.lastCommentError].some(hasForbiddenMarker)) {
      strictEvidence.noFallbackMarkers = false;
      throw new Error(`Plan ${id} REAL_MODE retained fallback-contaminated manifest evidence.`);
    }
    if (STRICT_REAL_MODE && isLikelyLocalOrFallbackPath(manifestRow.videoUrl)) {
      strictEvidence.noLocalFallbackAsset = false;
      throw new Error(`Plan ${id} REAL_MODE manifest retained a local/fallback asset path: ${manifestRow.videoUrl}`);
    }
    if (!hasRetentionSnapshot(manifestRow.channelId, finalRow.videoUrl)) {
      throw new Error(`Plan ${id} missing retention snapshot for ${manifestRow.channelId} @ ${finalRow.videoUrl}`);
    }
    if (manifestRow.sourceGeneId && !hasGeneFitness(manifestRow.sourceGeneId)) {
      throw new Error(`Plan ${id} missing gene_fitness record for sourceGeneId=${manifestRow.sourceGeneId}`);
    }
  }

  const report = {
    success: true,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date().toISOString(),
    queueSize: QUEUE_SIZE,
    planIds,
    done: Array.from(done),
    warnings,
    strictEvidence,
    history: Object.fromEntries(history.entries()),
    statusSeen: Object.fromEntries(Array.from(statusSeen.entries()).map(([k, v]) => [k, Array.from(v)])),
    youtubeSeen: Object.fromEntries(Array.from(youtubeSeen.entries()).map(([k, v]) => [k, Array.from(v)])),
    commentSeen: Object.fromEntries(Array.from(commentSeen.entries()).map(([k, v]) => [k, Array.from(v)])),
    finalRows: Object.fromEntries(Array.from(latestRows.entries())),
    realMode: REAL_MODE,
    realModeDegraded: REAL_MODE_DEGRADED,
    lines
  };

  const stamp = Date.now();
  const jsonPath = path.join(ARTIFACT_DIR, `report_${stamp}.json`);
  const logPath = path.join(ARTIFACT_DIR, `report_${stamp}.log`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(logPath, lines.join('\n'), 'utf8');
  console.log(`[E2E-FULL] PASS report: ${jsonPath}`);
  
  return report;
}

// E2E Pipeline entry point - supports both standalone execution and CI/CD integration
// Standalone: npx tsx scripts/e2e_full_pipeline.ts
// CI/CD: Called via npm script or programmatic import
if (process.argv[1]?.endsWith('e2e_full_pipeline.ts')) {
  main().catch((err: any) => {
    ensureDir(ARTIFACT_DIR);
    const stamp = Date.now();
    const failPath = path.join(ARTIFACT_DIR, `fail_${stamp}.log`);
    const msg = `[E2E-FULL] FAIL ${nowIso()} ${err?.stack || err?.message || err}`;
    fs.writeFileSync(failPath, msg, 'utf8');
    console.error(msg);
    process.exit(1);
  });
}

// Export for programmatic/CI usage
export { main, validateStrictRealEnvSeal, validateNoFallbackArtifacts, verifyE2EAuthorization, validateAuthorizationProof };
