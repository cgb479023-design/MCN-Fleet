import type { Express } from 'express';
import { DatabaseService } from '../services/databaseService';

/**
 * Closed-Loop Verification Bridge
 *
 * Provides programmatic verification that strict-real E2E plans completed
 * the full lifecycle: generation → upload → publication → learning.
 * Queryable by Playwright tests, CI/CD, and external systems.
 */

interface ClosedLoopVerification {
  status: 'pass' | 'fail' | 'pending';
  planId: string;
  verification: {
    publishedOnYouTube: boolean;
    noFallbackArtifacts: boolean;
    learningCompleted: boolean;
    videoUrlIsRealYoutube: boolean;
    retentionSnapshotExists: boolean;
    geneFitnessRecorded: boolean;
  };
  evidence: {
    publishedAt: number | null;
    youtubeUrl: string | null;
    youtubeStatus: string;
    learningStatus: string;
    genomeSignature: string | null;
    sourceGeneId: string | null;
    title: string | null;
    lastUploadError: string | null;
    lastCommentError: string | null;
    forbiddenMarkerViolations: string[];
    loginWallViolations: string[];
  };
  verifiedAt: string;
}

const STRICT_FORBIDDEN_MARKERS = [
  'fallback',
  'synthetic',
  'ghost',
  'login wall',
  'askstudio ui response unavailable',
  'seedance-fallback',
];

const LOGIN_WALL_MARKERS = [
  'accounts.google.com',
  'signin',
  'servicelogin',
  'verify it\'s you',
  'help keep your account secure',
];

function checkForbiddenMarkers(text: string | null): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const violations: string[] = [];
  for (const marker of STRICT_FORBIDDEN_MARKERS) {
    if (lower.includes(marker)) {
      violations.push(marker);
    }
  }
  return violations;
}

function checkLoginWallMarkers(text: string | null): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const violations: string[] = [];
  for (const marker of LOGIN_WALL_MARKERS) {
    if (lower.includes(marker.toLowerCase())) {
      violations.push(marker);
    }
  }
  return violations;
}

function isRealYoutubeUrl(url: string | null): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url) && url.includes('youtube.com/watch');
}

function hasNoFallbackArtifacts(row: any): boolean {
  const url = row.youtubeUrl || row.videoPath || '';
  // GHOST_ markers
  if (url.includes('GHOST_')) return false;
  // .runtime local paths
  if (url.toLowerCase().includes('.runtime')) return false;
  // seedance-fallback
  if (url.includes('seedance-fallback')) return false;
  // Local Windows absolute paths
  if (/^[a-zA-Z]:\\/.test(url)) return false;
  // Local Unix network paths
  if (/^\/\//.test(url)) return false;
  // Raw local file extensions (not YouTube)
  if (/\.(mp4|avi|mov|mkv|webm)([?#]|$)/i.test(url) && !url.includes('youtube.com')) return false;
  // Forbidden markers in title or error fields
  const allText = [row.title, row.lastUploadError, row.lastCommentError].filter(Boolean).join(' ').toLowerCase();
  for (const marker of STRICT_FORBIDDEN_MARKERS) {
    if (allText.includes(marker)) return false;
  }
  // Login-wall markers in error fields
  const errorText = [row.lastUploadError, row.lastCommentError].filter(Boolean).join(' ').toLowerCase();
  for (const marker of LOGIN_WALL_MARKERS) {
    if (errorText.includes(marker.toLowerCase())) return false;
  }
  return true;
}

function verifySinglePlan(db: any, planId: string): ClosedLoopVerification {
  const row = db.prepare(`
    SELECT id, channelId, title, status, youtubeStatus, youtubeUrl, videoPath,
           publishedAt, learningStatus, genomeSignature, sourceGeneId,
           lastUploadError, lastCommentError
    FROM manifests WHERE id = ?
  `).get(planId) as any;

  if (!row) {
    return {
      status: 'pending',
      planId,
      verification: {
        publishedOnYouTube: false,
        noFallbackArtifacts: false,
        learningCompleted: false,
        videoUrlIsRealYoutube: false,
        retentionSnapshotExists: false,
        geneFitnessRecorded: false,
      },
      evidence: {
        publishedAt: null,
        youtubeUrl: null,
        youtubeStatus: 'MISSING',
        learningStatus: 'MISSING',
        genomeSignature: null,
        sourceGeneId: null,
        title: null,
        lastUploadError: null,
        lastCommentError: null,
        forbiddenMarkerViolations: [],
        loginWallViolations: [],
      },
      verifiedAt: new Date().toISOString(),
    };
  }

  // Check retention snapshot
  let retentionSnapshotExists = false;
  try {
    const snapshot = db.prepare(`
      SELECT id FROM retention_snapshots
      WHERE channelId = ? AND videoUrl = ?
      LIMIT 1
    `).get(row.channelId, row.youtubeUrl || row.videoPath) as any;
    retentionSnapshotExists = !!snapshot;
  } catch { /* table may not exist yet */ }

  // Check gene fitness
  let geneFitnessRecorded = false;
  if (row.sourceGeneId) {
    try {
      const fitness = db.prepare(`
        SELECT geneId FROM gene_fitness WHERE geneId = ? LIMIT 1
      `).get(row.sourceGeneId) as any;
      geneFitnessRecorded = !!fitness;
    } catch { /* table may not exist yet */ }
  }

  // Collect violations
  const forbiddenViolations = [
    ...checkForbiddenMarkers(row.title),
    ...checkForbiddenMarkers(row.lastUploadError),
    ...checkForbiddenMarkers(row.lastCommentError),
  ];
  const loginViolations = [
    ...checkLoginWallMarkers(row.lastUploadError),
    ...checkLoginWallMarkers(row.lastCommentError),
  ];

  const publishedOnYouTube = row.status === 'PUBLISHED' && row.youtubeStatus === 'PUBLISHED';
  const noFallback = hasNoFallbackArtifacts(row) && forbiddenViolations.length === 0 && loginViolations.length === 0;
  const learningCompleted = row.learningStatus === 'COMPLETED';
  const videoUrlIsReal = isRealYoutubeUrl(row.youtubeUrl);

  const allPass = publishedOnYouTube && noFallback && learningCompleted && videoUrlIsReal
    && retentionSnapshotExists && (geneFitnessRecorded || !row.sourceGeneId);

  return {
    status: allPass ? 'pass' : (row.status === 'PUBLISHED' ? 'fail' : 'pending'),
    planId,
    verification: {
      publishedOnYouTube,
      noFallbackArtifacts: noFallback,
      learningCompleted,
      videoUrlIsRealYoutube: videoUrlIsReal,
      retentionSnapshotExists,
      geneFitnessRecorded: geneFitnessRecorded || !row.sourceGeneId,
    },
    evidence: {
      publishedAt: row.publishedAt ?? null,
      youtubeUrl: row.youtubeUrl ?? row.videoPath ?? null,
      youtubeStatus: row.youtubeStatus ?? 'MISSING',
      learningStatus: row.learningStatus ?? 'MISSING',
      genomeSignature: row.genomeSignature ?? null,
      sourceGeneId: row.sourceGeneId ?? null,
      title: row.title ?? null,
      lastUploadError: row.lastUploadError ?? null,
      lastCommentError: row.lastCommentError ?? null,
      forbiddenMarkerViolations: forbiddenViolations,
      loginWallViolations: loginViolations,
    },
    verifiedAt: new Date().toISOString(),
  };
}

export function registerE2EVerificationRoutes(app: Express): void {
  // Batch verification — all manifests from current E2E run
  app.get('/api/e2e/verify-closed-loop', (_req, res) => {
    try {
      const db = DatabaseService.getInstance();
      const prefix = process.env.E2E_ONLY_MANIFEST_PREFIX || '';
      let rows: any[];

      if (prefix) {
        rows = db.prepare(`
          SELECT id FROM manifests WHERE id LIKE ? ORDER BY updatedAt DESC LIMIT 50
        `).all(`${prefix}%`) as any[];
      } else {
        rows = db.prepare(`
          SELECT id FROM manifests ORDER BY updatedAt DESC LIMIT 50
        `).all() as any[];
      }

      const results = rows.map((r: any) => verifySinglePlan(db, r.id));
      const allPass = results.length > 0 && results.every(r => r.status === 'pass');
      const anyPending = results.some(r => r.status === 'pending');

      res.json({
        status: 'success',
        data: {
          overallStatus: allPass ? 'pass' : (anyPending ? 'pending' : 'fail'),
          totalPlans: results.length,
          passed: results.filter(r => r.status === 'pass').length,
          failed: results.filter(r => r.status === 'fail').length,
          pending: results.filter(r => r.status === 'pending').length,
          results,
        },
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // Single plan verification
  app.get('/api/e2e/verify-closed-loop/:planId', (req, res) => {
    try {
      const db = DatabaseService.getInstance();
      const result = verifySinglePlan(db, req.params.planId);
      res.json({ status: 'success', data: result });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });
}
