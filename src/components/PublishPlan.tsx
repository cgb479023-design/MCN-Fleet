import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Clock, AlertTriangle, PlayCircle, MessageSquare, Video, CheckCircle, Rocket, RefreshCw, Brain, FileVideo, Activity } from 'lucide-react';
import { ApiService } from '../services/apiService';

interface PlannedVideo {
  id: string;
  title: string;
  status: string;
  scheduledDate?: string;
  scheduledTime?: string;
  scheduledAtUtc?: string;
  videoUrl?: string;
  youtubeUrl?: string;
  youtubeVideoId?: string;
  youtubeStatus?: string;
  processingStatus?: string;
  uploadProgress?: number | null;
  commentStatus?: string;
  ownerCommentStatus?: string;
  pinnedCommentStatus?: string;
  ghostCommentStatus?: string;
  preferredPlatform?: string;
  tags?: string | null;
  playlists?: string | null;
  alteredContent?: string | null;
  metadataContractStatus?: string | null;
  metadataRepairJson?: string | null;
  metadataRepairedAt?: number | null;
  videoPath?: string;
  localVideoPath?: string;
  assetBytes?: number | null;
  assetQualityStatus?: string | null;
  assetQualityJson?: string | null;
  assetHash?: string | null;
  errorCategory?: string | null;
  nextRetryAt?: number | null;
  growthComplianceStatus?: string | null;
  growthComplianceNotes?: string | null;
  experimentId?: string | null;
  experimentArm?: string | null;
  learningSampleStatus?: string | null;
  learningConfidence?: number | null;
  learningSampleSize?: number | null;
  learningWindow?: string | null;
  learningDueAt?: number | null;
  sourceGeneId?: string | null;
  genomeSignature?: string | null;
  learningStatus?: string | null;
  geneFitnessStatus?: string | null;
  geneFitness?: {
    status?: string;
    failureReasons?: string;
    selectionScore?: number;
    retentionScore?: number;
    lastApv?: number;
    lastRetentionRate?: number;
  } | null;
  feedbackTelemetry?: {
    telemetrySource?: string | null;
    firstHourVelocity?: number | null;
    shortsFeedShare?: number | null;
    rewatchRatio?: number | null;
    studioMetricConfidence?: number | null;
    retentionRate?: number | null;
    avdPercent?: number | null;
    first3sHold?: number | null;
    completionRate?: number | null;
    createdAt?: number | null;
  } | null;
  publishedAt?: number | null;
  retryCount?: number;
  lastError?: string | null;
  lastUploadError?: string | null;
  lastCommentError?: string | null;
  provenance?: string | null;
  authTimestamp?: number | null;
}

interface ExperimentArmSummary {
  experimentId: string;
  experimentArm: string;
  total: number;
  published: number;
  qualityPassed: number;
  learningComplete: number;
  insufficientSample: number;
  failed: number;
  avgConfidence: number;
  avgSampleSize: number;
  avgRetention: number;
  winRate: number;
  recommendation: string;
}

interface OperationsSnapshot {
  generatedAssets: number;
  generationRetryDue: number;
  uploadRetryDue: number;
  learningDue: number;
  learningWaiting?: number;
  nextLearningDueAt?: number | null;
  authRequired: number;
  qualityBlocked: number;
  metadataBlocked?: number;
  metadataAuditDue?: number;
  platformBusyBacklog: number;
  selectorDriftBacklog: number;
  compliantGrowthOnly: number;
  promotedArms: number;
  pausedArms: number;
  keepTestingArms: number;
  nextAction: string;
}

const terminalUploadStates = new Set(['SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED']);
const failedStates = new Set(['GENERATION_FAILED', 'UPLOAD_FAILED', 'NEEDS_REVIEW', 'FAILED']);

function normalized(value?: string | null): string {
  return String(value || '').toUpperCase();
}

function getUploadProgress(video: PlannedVideo): number {
  const explicitProgress = typeof video.uploadProgress === 'number' ? video.uploadProgress : 0;
  if (terminalUploadStates.has(normalized(video.status))) return 100;
  return Math.max(0, Math.min(100, explicitProgress));
}

function getStageState(video: PlannedVideo, stage: 'PLAN' | 'GENERATE' | 'UPLOAD' | 'SCHEDULE' | 'PUBLISH' | 'COMMENT' | 'LEARN'): 'complete' | 'active' | 'failed' | 'pending' {
  const status = normalized(video.status);
  const commentStatus = normalized(video.commentStatus);
  const ownerCommentStatus = normalized(video.ownerCommentStatus);
  const learningStatus = normalized(video.learningStatus);

  if (failedStates.has(status) || normalized(video.youtubeStatus) === 'FAILED') {
    if (stage === 'PLAN') return 'complete';
    if (stage === 'GENERATE' && (status === 'GENERATION_FAILED' || normalized(video.assetQualityStatus) === 'FAILED' || normalized(video.errorCategory) === 'QUALITY_GATE')) return 'failed';
    if (stage === 'UPLOAD' && (status === 'UPLOAD_FAILED' || normalized(video.youtubeStatus) === 'FAILED')) return 'failed';
    if (stage === 'COMMENT' && (commentStatus === 'FAILED' || ownerCommentStatus === 'FAILED')) return 'failed';
    if (stage === 'LEARN' && learningStatus === 'FAILED') return 'failed';
    return 'pending';
  }

  if (stage === 'PLAN') return status ? 'complete' : 'pending';
  if (stage === 'GENERATE') {
    if (status === 'GENERATING') return 'active';
    if (['GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(status)) return 'complete';
    return 'pending';
  }
  if (stage === 'UPLOAD') {
    if (status === 'UPLOADING_DOM') return 'active';
    if (['SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(status)) return 'complete';
    return 'pending';
  }
  if (stage === 'SCHEDULE') {
    if (status === 'SCHEDULED') return 'complete';
    if (status === 'PUBLISHED') return 'complete';
    if (status === 'PUBLISH_VERIFYING') return video.scheduledDate ? 'complete' : 'pending';
    return 'pending';
  }
  if (stage === 'PUBLISH') {
    if (status === 'PUBLISHED') return 'complete';
    if (status === 'PUBLISH_VERIFYING' || status === 'SCHEDULED') return 'active';
    return 'pending';
  }
  if (stage === 'COMMENT') {
    if (commentStatus === 'FAILED' || ownerCommentStatus === 'FAILED') return 'failed';
    if (commentStatus === 'POSTING' || ownerCommentStatus === 'POSTING') return 'active';
    if (commentStatus === 'POSTED' || ownerCommentStatus === 'POSTED') return 'complete';
    return 'pending';
  }
  if (stage === 'LEARN') {
    if (learningStatus === 'FAILED') return 'failed';
    if (learningStatus === 'PROCESSING') return 'active';
    if (learningStatus === 'COMPLETED') return 'complete';
    return status === 'PUBLISHED' ? 'active' : 'pending';
  }
  return 'pending';
}

function stageClass(state: ReturnType<typeof getStageState>): string {
  if (state === 'complete') return 'border-[#00ff00] bg-[#003300] text-[#00ff00]';
  if (state === 'active') return 'border-yellow-400 bg-yellow-950/30 text-yellow-300';
  if (state === 'failed') return 'border-red-500 bg-red-950/40 text-red-300';
  return 'border-[#00ff00]/20 bg-black/30 text-[#00aa00]/70';
}

function metricWidth(value: number): string {
  return `${Math.max(0, Math.min(100, Math.round(value * 100)))}%`;
}

function metricLabel(value?: number | null, decimals = 2): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(decimals) : 'n/a';
}

function parseAssetQuality(value?: string | null): Record<string, any> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export const PublishPlan: React.FC = () => {
  const [videos, setVideos] = useState<PlannedVideo[]>([]);
  const [experiments, setExperiments] = useState<ExperimentArmSummary[]>([]);
  const [operations, setOperations] = useState<OperationsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<string | null>(null);

  const fetchPlan = useCallback(async () => {
    try {
      const res = await ApiService.get<{ data: PlannedVideo[] }>('/api/ypp/plan');
      setVideos(res.data || []);
      const [experimentRes, operationsRes] = await Promise.allSettled([
        ApiService.get<{ data: ExperimentArmSummary[] }>('/api/ypp/experiments'),
        ApiService.get<{ data: OperationsSnapshot }>('/api/ypp/operations'),
      ]);
      if (experimentRes.status === 'fulfilled') setExperiments(experimentRes.value.data || []);
      if (operationsRes.status === 'fulfilled') setOperations(operationsRes.value.data || null);
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to load publish plan');
    } finally {
      setLoading(false);
    }
  }, []);

  const queueAction = async (video: PlannedVideo, action: 'generate' | 'publish' | 'feedback' | 'repair-metadata') => {
    setActionId(`${video.id}:${action}`);
    setError(null);
    setActionResult(null);
    try {
      await ApiService.post(`/api/ypp/plan/${encodeURIComponent(video.id)}/${action}`, {});
      await fetchPlan();
    } catch (e: any) {
      setError(e.message || `Failed to queue ${action}`);
    } finally {
      setActionId(null);
    }
  };

  const runOperationsTick = async () => {
    setActionId('operations:tick');
    setError(null);
    setActionResult(null);
    try {
      await ApiService.post('/api/ypp/operations/tick', {});
      await fetchPlan();
    } catch (e: any) {
      setError(e.message || 'Failed to run operations tick');
    } finally {
      setActionId(null);
    }
  };

  const runMetadataBackfill = async () => {
    setActionId('metadata:backfill');
    setError(null);
    setActionResult(null);
    try {
      const res = await ApiService.post<{ data: { scanned: number; passed: number; repaired: number; failed: number } }>('/api/ypp/metadata/backfill', { limit: 100 });
      setActionResult(`Metadata audit: scanned ${res.data.scanned}, passed ${res.data.passed}, repaired ${res.data.repaired}, failed ${res.data.failed}`);
      await fetchPlan();
    } catch (e: any) {
      setError(e.message || 'Failed to backfill metadata contracts');
    } finally {
      setActionId(null);
    }
  };

  useEffect(() => {
    void fetchPlan();
    const interval = setInterval(fetchPlan, 10000);
    return () => clearInterval(interval);
  }, [fetchPlan]);

  return (
    <div data-testid="view-plan" className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-24 md:p-8 md:pt-24 overflow-x-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8 flex justify-between items-end">
          <div>
            <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
              <Calendar className="w-10 h-10 text-[#00ff00]" />
              Publish Plan V2
            </h1>
            <p className="text-xs md:text-sm text-[#00aa00] mt-2 uppercase tracking-[0.3em] font-bold">
              Real queue state. Zero simulation in effect.
            </p>
          </div>
        </header>

        <div data-testid="publish-plan-queue" className="bg-[#001100] border border-[#00ff00]/30 p-6 shadow-[0_0_15px_rgba(0,255,0,0.1)]">
          <div data-testid="publish-plan-operations-panel" className="mb-5 border border-[#00ff00]/20 bg-black/30 p-3">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="text-xs uppercase tracking-widest text-[#00aa00] flex items-center gap-2">
                <Activity className="w-3 h-3" /> Operations
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                <button
                  data-testid="publish-plan-action-metadata-backfill"
                  disabled={Boolean(actionId)}
                  onClick={runMetadataBackfill}
                  className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40"
                >
                  {actionId === 'metadata:backfill' ? 'Auditing...' : 'Audit Metadata'}
                </button>
                <button
                  data-testid="publish-plan-action-operations-tick"
                  disabled={Boolean(actionId)}
                  onClick={runOperationsTick}
                  className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40"
                >
                  {actionId === 'operations:tick' ? 'Queueing...' : 'Run Ops Tick'}
                </button>
              </div>
            </div>
            {actionResult && (
              <div data-testid="publish-plan-action-result" className="mb-3 border border-[#00ff00]/10 bg-[#001100] p-2 text-xs text-[#00aa00]">
                {actionResult}
              </div>
            )}
            {operations ? (
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
                <div data-testid="publish-plan-ops-next-action" className="border border-[#00ff00]/10 p-2 md:col-span-2">NEXT: {operations.nextAction}</div>
                <div data-testid="publish-plan-ops-upload-retry" className="border border-[#00ff00]/10 p-2">UPLOAD RETRY: {operations.uploadRetryDue}</div>
                <div data-testid="publish-plan-ops-generation-retry" className="border border-[#00ff00]/10 p-2">GEN RETRY: {operations.generationRetryDue}</div>
                <div data-testid="publish-plan-ops-learning-due" className="border border-[#00ff00]/10 p-2">LEARN DUE: {operations.learningDue}</div>
                <div data-testid="publish-plan-ops-learning-waiting" className="border border-[#00ff00]/10 p-2">LEARN WAIT: {operations.learningWaiting ?? 0}</div>
                <div data-testid="publish-plan-ops-next-learning-due" className="border border-[#00ff00]/10 p-2 md:col-span-2">NEXT LEARN: {operations.nextLearningDueAt ? new Date(operations.nextLearningDueAt).toLocaleString() : 'n/a'}</div>
                <div data-testid="publish-plan-ops-auth-required" className="border border-[#00ff00]/10 p-2">AUTH: {operations.authRequired}</div>
                <div data-testid="publish-plan-ops-quality-blocked" className="border border-[#00ff00]/10 p-2">QUALITY: {operations.qualityBlocked}</div>
                <div data-testid="publish-plan-ops-metadata-blocked" className="border border-[#00ff00]/10 p-2">META: {operations.metadataBlocked ?? 0}</div>
                <div data-testid="publish-plan-ops-metadata-audit-due" className="border border-[#00ff00]/10 p-2">META AUDIT: {operations.metadataAuditDue ?? 0}</div>
                <div data-testid="publish-plan-ops-promoted-arms" className="border border-[#00ff00]/10 p-2">PROMOTE: {operations.promotedArms}</div>
                <div data-testid="publish-plan-ops-paused-arms" className="border border-[#00ff00]/10 p-2">PAUSE: {operations.pausedArms}</div>
                <div data-testid="publish-plan-ops-keep-testing" className="border border-[#00ff00]/10 p-2">TESTING: {operations.keepTestingArms}</div>
                <div data-testid="publish-plan-ops-compliance" className="border border-[#00ff00]/10 p-2">OWNER ONLY: {operations.compliantGrowthOnly}</div>
              </div>
            ) : loading ? (
              <div data-testid="publish-plan-operations-empty" className="text-xs text-[#005500]">Loading operations snapshot...</div>
            ) : (
              <div data-testid="publish-plan-operations-empty" className="text-xs text-[#005500]">No operations snapshot yet.</div>
            )}
          </div>

          <div data-testid="publish-plan-experiment-panel" className="mb-5 border border-[#00ff00]/20 bg-black/30 p-3">
            <div className="text-xs uppercase tracking-widest text-[#00aa00] mb-3">Experiment Arms</div>
            {experiments.length ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {experiments.slice(0, 6).map(experiment => (
                  <div key={`${experiment.experimentId}:${experiment.experimentArm}`} data-testid="publish-plan-experiment-card" className="border border-[#00ff00]/10 p-3 text-xs">
                    <div className="font-bold text-[#00ff00] break-words">{experiment.experimentArm}</div>
                    <div className="text-[#00aa00]/80 break-words">{experiment.experimentId}</div>
                    <div className="mt-2">WIN: {experiment.winRate.toFixed(2)} / CONF: {experiment.avgConfidence.toFixed(2)}</div>
                    <div>SAMPLE: {experiment.avgSampleSize.toFixed(0)} / PUBLISHED: {experiment.published}</div>
                    <div>QUALITY: {experiment.qualityPassed}/{experiment.total} / FAILED: {experiment.failed}</div>
                    <div data-testid="publish-plan-experiment-bars" className="mt-3 space-y-2">
                      <div>
                        <div className="flex justify-between text-[10px] uppercase tracking-widest"><span>Win</span><span>{experiment.winRate.toFixed(2)}</span></div>
                        <div className="h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                          <div className="h-full bg-[#00ff00]" style={{ width: metricWidth(experiment.winRate) }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] uppercase tracking-widest"><span>Confidence</span><span>{experiment.avgConfidence.toFixed(2)}</span></div>
                        <div className="h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                          <div className="h-full bg-sky-400" style={{ width: metricWidth(experiment.avgConfidence) }} />
                        </div>
                      </div>
                    </div>
                    <div className="mt-1 text-[#00aa00]">{experiment.recommendation}</div>
                  </div>
                ))}
              </div>
            ) : loading ? (
              <div data-testid="publish-plan-experiment-empty" className="text-xs text-[#005500]">Loading experiment arms...</div>
            ) : (
              <div data-testid="publish-plan-experiment-empty" className="text-xs text-[#005500]">No experiment arms yet.</div>
            )}
          </div>

          {loading && <div data-testid="publish-plan-loading" className="text-center py-10 text-[#00aa00] animate-pulse">Syncing matrix data...</div>}
          {!loading && error && (
            <div data-testid="publish-plan-error" className="border border-red-500/50 bg-red-950/40 text-red-300 p-4 mb-4 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> {error}
            </div>
          )}
          {!loading && !videos.length && !error && (
            <div data-testid="publish-plan-empty" className="text-center py-10 text-[#005500]">No live plans found.</div>
          )}

          <div className="space-y-4">
            {videos.map(video => {
              const assetQuality = parseAssetQuality(video.assetQualityJson);
              return (
              <div key={video.id} data-testid="publish-plan-row" data-testid-plan-card data-plan-id={video.id} className="border border-[#00ff00]/20 bg-[#020202] p-4 hover:border-[#00ff00]/50 transition-colors">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex-1">
                    <h3 data-testid="publish-plan-title" className="text-lg font-bold text-[#00ff00] tracking-tight">{video.title}</h3>
                    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#00aa00] tracking-widest">
                      <div data-testid="publish-plan-cell-id" data-testid-cell-id>ID: {video.id}</div>
                      <div data-testid="publish-plan-cell-status" data-testid-cell-status>STATUS: {video.status}</div>
                      <div data-testid="publish-plan-cell-engine" data-testid-cell-engine>ENGINE: {video.preferredPlatform || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-altered-content" data-testid-cell-altered-content>ALTERED: {video.alteredContent || 'YES'}</div>
                      <div data-testid="publish-plan-cell-youtube-status" data-testid-cell-youtube-status>YT: {video.youtubeStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-processing-status" data-testid-cell-processing-status>PROCESSING: {video.processingStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-upload-progress" data-testid-cell-upload-progress>UPLOAD: {getUploadProgress(video)}%</div>
                      <div data-testid="publish-plan-cell-asset-bytes" data-testid-cell-asset-bytes>ASSET: {video.assetBytes ? `${(video.assetBytes / 1024 / 1024).toFixed(2)} MB` : 'n/a'}</div>
                      <div data-testid="publish-plan-cell-asset-quality" data-testid-cell-asset-quality>QUALITY: {video.assetQualityStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-comment-status" data-testid-cell-comment-status>COMMENT: {video.commentStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-owner-comment-status" data-testid-cell-owner-comment-status>OWNER COMMENT: {video.ownerCommentStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-pinned-comment-status" data-testid-cell-pinned-comment-status>PINNED COMMENT: {video.pinnedCommentStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-learning-status" data-testid-cell-learning-status>LEARNING: {video.learningStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-learning-confidence" data-testid-cell-learning-confidence>
                        SAMPLE: {video.learningSampleStatus || 'n/a'} / {video.learningSampleSize ?? 'n/a'} / {typeof video.learningConfidence === 'number' ? video.learningConfidence.toFixed(2) : 'n/a'}
                      </div>
                      <div data-testid="publish-plan-cell-learning-window" data-testid-cell-learning-window>WINDOW: {video.learningWindow || 'n/a'} / DUE: {video.learningDueAt ? new Date(video.learningDueAt).toLocaleString() : 'n/a'}</div>
                      <div data-testid="publish-plan-cell-source-gene" data-testid-cell-source-gene>SOURCE GENE: {video.sourceGeneId || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-gene-fitness" data-testid-cell-gene-fitness>GENE FITNESS: {video.geneFitnessStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-experiment" data-testid-cell-experiment>EXPERIMENT: {video.experimentId || 'n/a'} / {video.experimentArm || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-error-category" data-testid-cell-error-category>ERROR: {video.errorCategory || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-next-retry" data-testid-cell-next-retry>NEXT RETRY: {video.nextRetryAt ? new Date(video.nextRetryAt).toLocaleString() : 'n/a'}</div>
                      <div data-testid="publish-plan-cell-ghost-comment-status" data-testid-cell-ghost-comment-status>SECONDARY COMMENT: {video.ghostCommentStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-growth-compliance" data-testid-cell-growth-compliance>GROWTH: {video.growthComplianceStatus || 'n/a'}</div>
                      <div data-testid="publish-plan-cell-retries" data-testid-cell-retries>RETRIES: {video.retryCount ?? 0}</div>
                      <div data-testid="publish-plan-cell-youtube-video-id" data-testid-cell-youtube-video-id>VIDEO ID: {video.youtubeVideoId || 'n/a'}</div>
                    </div>
                    {video.provenance && (
                      <div className="mt-4 border-t border-[#00ff00]/10 pt-4">
                        <div className="text-[10px] uppercase tracking-[0.2em] text-[#00aa00] mb-2 font-bold">Metadata Sovereignty Proof</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <div className="text-[9px] text-[#008800] mb-1">PROVENANCE SIGNATURE</div>
                            <div 
                              data-testid={`publish-plan-metadata-provenance-${video.id}`}
                              className="bg-black/50 border border-[#00ff00]/10 p-2 text-[9px] break-all font-mono text-[#00ff00]/70"
                            >
                              {video.provenance}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] text-[#008800] mb-1">AUTH TIMESTAMP</div>
                            <div 
                              data-testid={`publish-plan-metadata-auth-timestamp-${video.id}`}
                              className="bg-black/50 border border-[#00ff00]/10 p-2 text-[9px] font-mono text-[#00ff00]/70"
                            >
                              {video.authTimestamp ? new Date(video.authTimestamp).toISOString() : 'n/a'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

<div className="flex items-center gap-3">
                     {video.youtubeUrl && (
                       <a 
                         data-testid={`publish-plan-video-url-${video.id}`}
                         data-testid-youtube-link 
                         href={video.youtubeUrl} 
                         target="_blank" 
                         rel="noopener noreferrer" 
                         className="p-2 border border-[#00ff00] hover:bg-[#00ff00] hover:text-black transition-colors" 
                         title="View on YouTube"
                       >
                         <PlayCircle className="w-4 h-4" />
                       </a>
                     )}
                     <div data-testid="publish-plan-status-badge" data-testid-status-badge className="px-3 py-1 border border-[#00ff00]/30 text-xs font-bold tracking-widest uppercase flex items-center gap-2">
                       <Video className="w-4 h-4" /> {video.status}
                     </div>
                   </div>
                </div>

<div data-testid="publish-plan-stage-strip" data-testid-stage-strip className="mt-4 grid grid-cols-2 md:grid-cols-7 gap-2">
                   {(['PLAN', 'GENERATE', 'UPLOAD', 'SCHEDULE', 'PUBLISH', 'COMMENT', 'LEARN'] as const).map(stage => {
                     const state = getStageState(video, stage);
                     return (
                       <div 
                         key={stage} 
                         data-testid={`publish-plan-stage-${video.id}-${stage.toLowerCase()}`}
                         data-testid-stage-strip-cell 
                         className={`border px-2 py-2 text-[10px] font-bold tracking-widest text-center ${stageClass(state)}`}
                       >
                         <div>{stage}</div>
                         <div className="mt-1 opacity-80">{state.toUpperCase()}</div>
                       </div>
                     );
                   })}
                 </div>

<div data-testid="publish-plan-actions" data-testid-actions className="mt-4 flex flex-wrap gap-2">
                   <button
                     data-testid="publish-plan-action-generate" data-testid-action-generate
                     disabled={Boolean(actionId) || (
                       ['GENERATING', 'GENERATED_ASSET', 'UPLOADING_DOM', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(normalized(video.status))
                       && normalized(video.assetQualityStatus) !== 'FAILED'
                       && normalized(video.errorCategory) !== 'QUALITY_GATE'
                     )}
                     onClick={() => queueAction(video, 'generate')}
                     className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40 flex items-center gap-2"
                   >
                     <FileVideo className="w-3 h-3" /> {actionId === `${video.id}:generate` ? 'Queueing...' : 'Generate Asset'}
                   </button>
                   <button
                     data-testid="publish-plan-action-publish" data-testid-action-publish
                     disabled={Boolean(actionId) || !video.localVideoPath || normalized(video.assetQualityStatus) === 'FAILED' || normalized(video.status) === 'PUBLISHED'}
                     onClick={() => queueAction(video, 'publish')}
                     className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40 flex items-center gap-2"
                   >
                     <Rocket className="w-3 h-3" /> {actionId === `${video.id}:publish` ? 'Queueing...' : 'Publish'}
                   </button>
                   <button
                     data-testid="publish-plan-action-feedback" data-testid-action-feedback
                     disabled={Boolean(actionId) || !video.youtubeUrl || !video.youtubeVideoId || normalized(video.status) !== 'PUBLISHED' || normalized(video.youtubeStatus) !== 'PUBLISHED'}
                     onClick={() => queueAction(video, 'feedback')}
                     className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40 flex items-center gap-2"
                   >
                     <RefreshCw className="w-3 h-3" /> {actionId === `${video.id}:feedback` ? 'Queueing...' : 'Resume Feedback'}
                   </button>
                   <button
                     data-testid="publish-plan-action-repair-metadata" data-testid-action-repair-metadata
                     disabled={Boolean(actionId) || normalized(video.errorCategory) !== 'METADATA_CONTRACT'}
                     onClick={() => queueAction(video, 'repair-metadata')}
                     className="px-3 py-2 border border-[#00ff00]/40 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40 flex items-center gap-2"
                   >
                     <FileVideo className="w-3 h-3" /> {actionId === `${video.id}:repair-metadata` ? 'Repairing...' : 'Repair Metadata'}
                   </button>
                 </div>

                <div data-testid="publish-plan-upload-progress" data-testid-upload-progress className="mt-4 border border-[#00ff00]/10 bg-black/30 p-3">
                  <div className="mb-2 flex justify-between text-xs uppercase tracking-widest text-[#00aa00]">
                    <span>Upload Progress</span>
                    <span data-testid="publish-plan-upload-progress-value" data-testid-upload-progress-value>{getUploadProgress(video)}%</span>
                  </div>
                  <div className="h-2 bg-[#001100] border border-[#00ff00]/20 overflow-hidden">
                    <div
                      data-testid="publish-plan-upload-progress-bar" data-testid-upload-progress-bar
                      className="h-full bg-[#00ff00] transition-all"
                      style={{ width: `${getUploadProgress(video)}%` }}
                    />
                  </div>
                </div>

<div data-testid="publish-plan-feedback-telemetry" data-testid-feedback-telemetry className="mt-4 border border-[#00ff00]/10 bg-black/30 p-3">
                  <div className="mb-3 flex flex-col md:flex-row md:items-center md:justify-between gap-1 text-xs uppercase tracking-widest text-[#00aa00]">
                    <span className="flex items-center gap-2"><Activity className="w-3 h-3" /> Feedback Telemetry</span>
                    <span data-testid="publish-plan-feedback-source" data-testid-feedback-source>SOURCE: {video.feedbackTelemetry?.telemetrySource || 'n/a'}</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-[10px] uppercase tracking-widest">
                    {
                      [
                        {
                          key: 'vph',
                          label: 'VPH',
                          value: metricLabel(video.feedbackTelemetry?.firstHourVelocity, 0),
                          width: Math.min(1, (video.feedbackTelemetry?.firstHourVelocity || 0) / 2000),
                        },
                        {
                          key: 'shorts-feed',
                          label: 'Shorts Feed',
                          value: metricLabel(video.feedbackTelemetry?.shortsFeedShare),
                          width: video.feedbackTelemetry?.shortsFeedShare || 0,
                        },
                        {
                          key: 'rewatch',
                          label: 'Rewatch',
                          value: metricLabel(video.feedbackTelemetry?.rewatchRatio),
                          width: Math.min(1, (video.feedbackTelemetry?.rewatchRatio || 0) / 1.5),
                        },
                        {
                          key: 'retention',
                          label: 'Retention',
                          value: metricLabel(video.feedbackTelemetry?.retentionRate),
                          width: video.feedbackTelemetry?.retentionRate || 0,
                        },
                        {
                          key: 'studio-confidence',
                          label: 'Studio Conf',
                          value: metricLabel(video.feedbackTelemetry?.studioMetricConfidence),
                          width: video.feedbackTelemetry?.studioMetricConfidence || 0,
                        },
                      ].map(metric => (
                        <div key={metric.key} data-testid={`publish-plan-feedback-${metric.key}`} data-testid-feedback-cell={metric.key}>
                          <div className="flex justify-between gap-2 mb-1">
                            <span>{metric.label}</span>
                            <span>{metric.value}</span>
                          </div>
                          <div className="h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                            <div className="h-full bg-[#00ff00]" style={{ width: metricWidth(metric.width) }} />
                          </div>
                        </div>
                      ))
                    }
                  </div>
                  <div data-testid="publish-plan-feedback-updated" data-testid-feedback-updated className="mt-2 text-[10px] text-[#00aa00]/70">
                    UPDATED: {video.feedbackTelemetry?.createdAt ? new Date(video.feedbackTelemetry.createdAt).toLocaleString() : 'n/a'}
                   </div>
                 </div>

                <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                  <div data-testid="publish-plan-schedule-card" className="border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><Clock className="w-3 h-3" /> Schedule</div>
                    <div>{video.scheduledDate || 'n/a'} {video.scheduledTime || ''}</div>
                    <div className="text-xs text-[#00aa00]/80 mt-1">UTC: {video.scheduledAtUtc || 'n/a'}</div>
                  </div>
                  <div data-testid="publish-plan-publish-card" className="border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Publish</div>
                    <div>{video.publishedAt ? new Date(video.publishedAt).toLocaleString() : 'Pending'}</div>
                  </div>
<div data-testid="publish-plan-gene-card" data-testid-gene-card className="border border-[#00ff00]/10 p-3 bg-black/20">
                     <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><Brain className="w-3 h-3" /> Gene</div>
                     <div className="text-xs break-words">{video.sourceGeneId || 'n/a'}</div>
                     <div className="text-xs text-[#00aa00]/80 mt-1">Fitness: {video.geneFitnessStatus || 'n/a'}</div>
                     <div className="text-xs text-[#00aa00]/80 mt-1">Confidence: {typeof video.learningConfidence === 'number' ? video.learningConfidence.toFixed(2) : 'n/a'}</div>
                   </div>
<div data-testid="publish-plan-asset-quality-card" data-testid-asset-quality-card className="border border-[#00ff00]/10 p-3 bg-black/20 md:col-span-2">
                     <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-2 flex items-center gap-1"><FileVideo className="w-3 h-3" /> Asset Gate</div>
                     <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-[#00aa00]/80">
                       <div>Status: {video.assetQualityStatus || assetQuality?.status || 'n/a'}</div>
                       <div>Probe: {assetQuality?.probeStatus || 'n/a'}</div>
                       <div>Container: {assetQuality?.container || 'n/a'}</div>
                       <div>Size: {video.assetBytes ? `${(video.assetBytes / 1024 / 1024).toFixed(2)} MB` : 'n/a'}</div>
                       <div>Duration: {typeof assetQuality?.durationSeconds === 'number' ? `${assetQuality.durationSeconds.toFixed(2)}s` : 'n/a'}</div>
                       <div>Frame: {assetQuality?.width && assetQuality?.height ? `${assetQuality.width}x${assetQuality.height}` : 'n/a'}</div>
                       <div>Aspect: {typeof assetQuality?.aspectRatio === 'number' ? assetQuality.aspectRatio.toFixed(3) : 'n/a'}</div>
                       <div>Codec: {assetQuality?.videoCodec || 'n/a'}</div>
                     </div>
                     <div className="mt-2 h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                       <div
                         className={normalized(video.assetQualityStatus || assetQuality?.status) === 'FAILED' ? 'h-full bg-red-500' : 'h-full bg-[#00ff00]'}
                         style={{ width: normalized(video.assetQualityStatus || assetQuality?.status) === 'FAILED' ? '100%' : assetQuality ? '100%' : '0%' }}
                       />
                     </div>
                     <div className="mt-2 text-xs text-[#00aa00]/70 break-words">Hash: {video.assetHash || assetQuality?.sha256 || 'n/a'}</div>
                     {Array.isArray(assetQuality?.reasons) && assetQuality.reasons.length > 0 && (
                       <div data-testid="publish-plan-asset-quality-reasons" data-testid-asset-quality-reasons className="mt-1 text-xs text-red-300 break-words">Reasons: {assetQuality.reasons.join(', ')}</div>
                     )}
                   </div>
<div data-testid="publish-plan-last-error-card" data-testid-last-error-card className="border border-[#00ff00]/10 p-3 bg-black/20">
                     <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><MessageSquare className="w-3 h-3" /> Last Error</div>
                     <div className="text-red-300 text-xs break-words">{video.lastError || video.lastUploadError || video.lastCommentError || 'None'}</div>
                     <div className="text-xs text-[#00aa00]/80 mt-1">Category: {video.errorCategory || 'n/a'}</div>
                   </div>
<div data-testid="publish-plan-compliance-card" data-testid-compliance-card className="border border-[#00ff00]/10 p-3 bg-black/20">
                     <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Growth</div>
                     <div className="text-xs break-words">{video.growthComplianceStatus || 'n/a'}</div>
                     <div className="text-xs text-[#00aa00]/80 mt-1">{video.growthComplianceNotes || 'n/a'}</div>
                   </div>
<div data-testid="publish-plan-metadata-card" data-testid-metadata-card className="border border-[#00ff00]/10 p-3 bg-black/20 md:col-span-2">
                     <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><FileVideo className="w-3 h-3" /> Metadata</div>
                     <div className="text-xs text-[#00aa00]/80 break-words">Tags: {video.tags || 'n/a'}</div>
                     <div className="text-xs text-[#00aa00]/80 mt-1 break-words">Playlists: {video.playlists || 'n/a'}</div>
                     <div data-testid="publish-plan-metadata-contract-status" data-testid-metadata-contract-status className="text-xs text-[#00aa00]/80 mt-1">Contract: {video.metadataContractStatus || 'n/a'}{video.metadataRepairedAt ? ` / ${new Date(video.metadataRepairedAt).toLocaleString()}` : ''}</div>
                     {video.metadataRepairJson && (
                       <div data-testid="publish-plan-metadata-repair-json" data-testid-metadata-repair-json className="text-xs text-[#00aa00]/70 mt-1 break-words">Repair: {video.metadataRepairJson.slice(0, 220)}{video.metadataRepairJson.length > 220 ? '...' : ''}</div>
                     )}
                   </div>
                </div>
                {video.genomeSignature && (
                  <div data-testid="publish-plan-genome-card" className="mt-4 border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-2">7-Point / Retention Genome</div>
                    <div className="text-xs text-[#00aa00] break-words">
                      {video.genomeSignature.slice(0, 320)}{video.genomeSignature.length > 320 ? '...' : ''}
                    </div>
                  </div>
                )}
              </div>
            );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
