import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle, Clock, RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiService } from '../services/apiService';

interface OperationsTimelineStep {
  key: string;
  label: string;
  state: 'complete' | 'active' | 'failed' | 'pending';
}

interface OperationsTimeline {
  id: string;
  title: string;
  status: string;
  processingStatus?: string | null;
  experimentId?: string | null;
  experimentArm?: string | null;
  updatedAt?: number | null;
  steps: OperationsTimelineStep[];
}

interface OperationsRiskBucket {
  category: string;
  count: number;
  nextAction: string;
  latestManifestId?: string | null;
  latestError?: string | null;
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

interface OperationsDashboardResponse {
  snapshot: OperationsSnapshot;
  riskBuckets: OperationsRiskBucket[];
  timelines: OperationsTimeline[];
}

function stepClass(state: OperationsTimelineStep['state']): string {
  if (state === 'complete') return 'border-[#00ff00] bg-[#003300] text-[#00ff00]';
  if (state === 'active') return 'border-yellow-400 bg-yellow-950/30 text-yellow-300';
  if (state === 'failed') return 'border-red-500 bg-red-950/40 text-red-300';
  return 'border-[#00ff00]/20 bg-black/30 text-[#00aa00]/70';
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function healthScore(snapshot: OperationsSnapshot): number {
  const risk = snapshot.authRequired * 30
    + (snapshot.metadataBlocked - 0) * 22
    + (snapshot.metadataAuditDue - 0) * 8
    + snapshot.qualityBlocked * 18
    + snapshot.uploadRetryDue * 12
    + snapshot.generationRetryDue * 10
    + snapshot.learningDue * 5
    + snapshot.platformBusyBacklog * 4
    + snapshot.selectorDriftBacklog * 6;
  const momentum = Math.min(15, snapshot.generatedAssets * 1.5 + snapshot.promotedArms * 5 + snapshot.compliantGrowthOnly * 0.5);
  const rawScore = clampPercent(92 + momentum - risk);
  if (snapshot.authRequired > 0) return Math.min(rawScore, 55);
  if ((snapshot.metadataBlocked - 0) > 0) return Math.min(rawScore, 65);
  if ((snapshot.metadataAuditDue - 0) > 0) return Math.min(rawScore, 78);
  if (snapshot.qualityBlocked > 0) return Math.min(rawScore, 70);
  if (snapshot.uploadRetryDue + snapshot.generationRetryDue > 0) return Math.min(rawScore, 82);
  return rawScore;
}

function timelineCompletion(steps: OperationsTimelineStep[]): number {
  if (!steps.length) return 0;
  const complete = steps.filter(step => step.state === 'complete').length;
  const active = steps.filter(step => step.state === 'active').length;
  return clampPercent(((complete + active * 0.5) / steps.length) * 100);
}

function riskColor(count: number): string {
  if (count >= 10) return '#ef4444';
  if (count >= 3) return '#facc15';
  return '#00ff00';
}

export const OpsDashboard: React.FC = () => {
  const [dashboard, setDashboard] = useState<OperationsDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await ApiService.get<{ data: OperationsDashboardResponse }>('/api/ypp/operations/dashboard');
      setDashboard(res.data || null);
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to load operations dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  const runTick = async () => {
    setRunning(true);
    try {
      await ApiService.post('/api/ypp/operations/tick', {});
      await fetchDashboard();
    } catch (e: any) {
      setError(e.message || 'Failed to run operations tick');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void fetchDashboard();
    const interval = setInterval(fetchDashboard, 10000);
    return () => clearInterval(interval);
  }, [fetchDashboard]);

  const snapshot = dashboard?.snapshot;
  const score = snapshot ? healthScore(snapshot) : 0;

  return (
    <div data-testid="view-ops" className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-24 md:p-8 md:pt-24 overflow-x-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
          <div>
            <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
              <Activity className="w-10 h-10 text-[#00ff00]" />
              Ops Dashboard
            </h1>
            <p className="text-xs md:text-sm text-[#00aa00] mt-2 uppercase tracking-[0.3em] font-bold">
              Long-running operations, retry, risk, and learning control.
            </p>
          </div>
          <button
            data-testid="ops-action-run-tick"
            disabled={running}
            onClick={runTick}
            className="px-4 py-3 border border-[#00ff00]/50 text-xs uppercase tracking-widest hover:bg-[#003300] disabled:opacity-40 flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> {running ? 'Running...' : 'Run Ops Tick'}
          </button>
        </header>

        {loading && <div data-testid="ops-loading" className="text-center py-10 text-[#00aa00] animate-pulse">Loading operations...</div>}
        {!loading && error && (
          <div data-testid="ops-error" className="border border-red-500/50 bg-red-950/40 text-red-300 p-4 mb-4 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> {error}
          </div>
        )}

        {snapshot && (
          <section data-testid="ops-overview" className="border border-[#00ff00]/30 bg-[#001100] p-5 mb-5">
            <div className="text-xs uppercase tracking-widest text-[#00aa00] mb-4 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" /> Overview
            </div>

            <div data-testid="ops-visual-summary" className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-5 mb-5">
              <div className="border border-[#00ff00]/20 bg-black/30 p-4 flex items-center justify-center">
                <div
                  data-testid="ops-health-ring"
                  data-health-value={String(score)}
                  className="relative w-40 h-40 rounded-full grid place-items-center"
                  style={{ background: `conic-gradient(#00ff00 ${score * 3.6}deg, rgba(0,255,0,0.12) 0deg)` }}
                >
                  <div className="absolute inset-4 rounded-full bg-[#001100] border border-[#00ff00]/20" />
                  <div className="relative text-center">
                    <div className="text-4xl font-black">{score}</div>
                    <div className="text-[10px] uppercase tracking-widest text-[#00aa00]">Health</div>
                  </div>
                </div>
              </div>

              <div data-testid="ops-pipeline-funnel" className="border border-[#00ff00]/20 bg-black/30 p-4">
                <div className="text-xs uppercase tracking-widest text-[#00aa00] mb-4">Closed Loop Flow</div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  {[
                    { label: 'Assets', value: snapshot.generatedAssets, tone: '#00ff00' },
                    { label: 'Upload Retry', value: snapshot.uploadRetryDue, tone: '#facc15' },
                    { label: 'Learning Due', value: snapshot.learningDue, tone: '#38bdf8' },
                    { label: 'Learning Wait', value: snapshot.learningWaiting - 0, tone: '#14b8a6' },
                    { label: 'Metadata Risk', value: snapshot.metadataBlocked - 0, tone: '#a855f7' },
                    { label: 'Metadata Audit', value: snapshot.metadataAuditDue - 0, tone: '#22c55e' },
                    { label: 'Quality Risk', value: snapshot.qualityBlocked, tone: '#ef4444' },
                    { label: 'Auth Review', value: snapshot.authRequired, tone: '#fb923c' },
                  ].map(metric => {
                    const width = clampPercent(metric.value * 18 + 12);
                    return (
                      <div key={metric.label} className="min-w-0">
                        <div className="flex justify-between text-[10px] uppercase tracking-widest mb-2">
                          <span>{metric.label}</span>
                          <span>{metric.value}</span>
                        </div>
                        <div className="h-16 border border-[#00ff00]/10 bg-[#001100] flex items-end">
                          <div
                            className="w-full transition-all"
                            style={{ height: `${width}%`, backgroundColor: metric.tone, opacity: 0.72 }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
              <div data-testid="ops-next-action" className="border border-[#00ff00]/10 p-3 md:col-span-2">NEXT: {snapshot.nextAction}</div>
              <div data-testid="ops-generated-assets" className="border border-[#00ff00]/10 p-3">ASSETS: {snapshot.generatedAssets}</div>
              <div data-testid="ops-upload-retry" className="border border-[#00ff00]/10 p-3">UPLOAD RETRY: {snapshot.uploadRetryDue}</div>
              <div data-testid="ops-generation-retry" className="border border-[#00ff00]/10 p-3">GEN RETRY: {snapshot.generationRetryDue}</div>
              <div data-testid="ops-learning-due" className="border border-[#00ff00]/10 p-3">LEARN DUE: {snapshot.learningDue}</div>
              <div data-testid="ops-learning-waiting" className="border border-[#00ff00]/10 p-3">LEARN WAIT: {snapshot.learningWaiting - 0}</div>
              <div data-testid="ops-next-learning-due" className="border border-[#00ff00]/10 p-3 md:col-span-2">NEXT LEARN: {snapshot.nextLearningDueAt ? new Date(snapshot.nextLearningDueAt).toLocaleString() : 'n/a'}</div>
              <div data-testid="ops-auth-required" className="border border-[#00ff00]/10 p-3">AUTH: {snapshot.authRequired}</div>
              <div data-testid="ops-metadata-blocked" className="border border-[#00ff00]/10 p-3">META: {snapshot.metadataBlocked - 0}</div>
              <div data-testid="ops-metadata-audit-due" className="border border-[#00ff00]/10 p-3">META AUDIT: {snapshot.metadataAuditDue - 0}</div>
              <div data-testid="ops-quality-blocked" className="border border-[#00ff00]/10 p-3">QUALITY: {snapshot.qualityBlocked}</div>
              <div data-testid="ops-platform-busy" className="border border-[#00ff00]/10 p-3">BUSY: {snapshot.platformBusyBacklog}</div>
              <div data-testid="ops-selector-drift" className="border border-[#00ff00]/10 p-3">SELECTOR: {snapshot.selectorDriftBacklog}</div>
              <div data-testid="ops-promoted-arms" className="border border-[#00ff00]/10 p-3">PROMOTE: {snapshot.promotedArms}</div>
              <div data-testid="ops-paused-arms" className="border border-[#00ff00]/10 p-3">PAUSE: {snapshot.pausedArms}</div>
              <div data-testid="ops-owner-only" className="border border-[#00ff00]/10 p-3">OWNER ONLY: {snapshot.compliantGrowthOnly}</div>
            </div>
          </section>
        )}

        {!loading && !error && (
        <section data-testid="ops-risk-center" className="border border-[#00ff00]/30 bg-[#001100] p-5 mb-5">
          <div className="text-xs uppercase tracking-widest text-[#00aa00] mb-4 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> Risk Center
          </div>
          {dashboard?.riskBuckets.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {dashboard.riskBuckets.map(bucket => (
                <div key={bucket.category} data-testid="ops-risk-card" className="border border-[#00ff00]/10 bg-black/30 p-3 text-xs">
                  <div className="flex justify-between gap-3">
                    <span className="font-bold text-[#00ff00]">{bucket.category}</span>
                    <span>{bucket.count}</span>
                  </div>
                  <div className="mt-2 text-[#00aa00]">ACTION: {bucket.nextAction}</div>
                  <div className="mt-1 text-[#00aa00]/80">LATEST: {bucket.latestManifestId || 'n/a'}</div>
                  <div className="mt-1 text-red-300 break-words">{bucket.latestError || 'No error sample'}</div>
                  <div data-testid="ops-risk-heatbar" className="mt-3 h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${clampPercent(bucket.count * 8)}%`,
                        backgroundColor: riskColor(bucket.count),
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div data-testid="ops-risk-empty" className="text-xs text-[#005500]">No active risk buckets.</div>
          )}
        </section>
        )}

        {!loading && !error && (
        <section data-testid="ops-timeline" className="border border-[#00ff00]/30 bg-[#001100] p-5">
          <div className="text-xs uppercase tracking-widest text-[#00aa00] mb-4 flex items-center gap-2">
            <Clock className="w-4 h-4" /> Task Timeline
          </div>
          {dashboard?.timelines.length ? (
            <div className="space-y-3">
              {dashboard.timelines.map(item => (
                <div key={item.id} data-testid="ops-timeline-row" className="border border-[#00ff00]/10 bg-black/30 p-3">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-[#00ff00]">{item.title}</div>
                      <div className="text-[#00aa00]/80">{item.id}</div>
                    </div>
                    <div className="text-[#00aa00]">{item.status} / {item.processingStatus || 'n/a'}</div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 md:grid-cols-7 gap-2">
                    {item.steps.map(step => (
                      <div key={step.key} data-testid={`ops-timeline-step-${step.key}`} className={`border px-2 py-2 text-[10px] font-bold tracking-widest text-center ${stepClass(step.state)}`}>
                        <div>{step.label}</div>
                        <div className="mt-1 opacity-80">{step.state.toUpperCase()}</div>
                      </div>
                    ))}
                  </div>
                  <div data-testid="ops-timeline-progress" className="mt-3 h-2 bg-[#001100] border border-[#00ff00]/10 overflow-hidden">
                    <div
                      className="h-full bg-[#00ff00]"
                      style={{ width: `${timelineCompletion(item.steps)}%` }}
                    />
                  </div>
                  <div className="mt-2 text-[10px] text-[#00aa00]/70">
                    EXP: {item.experimentId || 'n/a'} / {item.experimentArm || 'n/a'}
                    {item.updatedAt ? ` / UPDATED: ${new Date(item.updatedAt).toLocaleString()}` : ''}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div data-testid="ops-timeline-empty" className="text-xs text-[#005500]">No timeline rows.</div>
          )}
        </section>
        )}
      </div>
    </div>
  );
};

