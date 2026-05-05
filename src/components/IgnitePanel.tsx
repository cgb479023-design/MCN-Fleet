import React, { useState } from 'react';
import { ApiService } from '../services/apiService';
import { CalendarClock, Cpu, Zap } from 'lucide-react';

interface PlanResponse {
  status: string;
  data: {
    predicted_apv: number;
    plan_id: string;
    action: string;
    content?: any;
  };
}

interface EvolutionResponse {
  status: string;
  data: {
    runId: string;
    manifestId: string | null;
    signal: {
      signalLevel: string;
      burstMode: boolean;
      apv: number;
      viralPotential: number;
      recommendedCadenceMinutes: number;
    };
    task: any;
    snapshots: any[];
  };
}

export const IgnitePanel: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [planMeta, setPlanMeta] = useState<{
    predictedApv?: number;
    planId?: string;
    model?: string;
    schedule?: string;
    workflow?: string;
    runId?: string;
    signalLevel?: string;
    burstMode?: boolean;
    viralPotential?: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workflowMode, setWorkflowMode] = useState<'legacy' | 'evolution'>('evolution');
  const [contentProvider, setContentProvider] = useState<'AskStudio' | 'default'>('AskStudio');
  const [preferredPlatform, setPreferredPlatform] = useState('geminigen');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  const handleGeneratePlan = async () => {
    setLoading(true);
    setError(null);
    try {
      if (workflowMode === 'evolution') {
        const response = await ApiService.post<EvolutionResponse>('/api/evolution/closed-loop', {
          channelId: 'KAREN_AI',
          preferredPlatform,
          collectSense: true,
          createManifest: true,
          contentProviderSequence: contentProvider === 'AskStudio' ? ['AskStudio'] : undefined,
        });
        setPlanMeta({
          predictedApv: response.data?.signal?.apv,
          planId: response.data?.manifestId || undefined,
          model: response.data?.task?.preferredPlatform || preferredPlatform,
          schedule: response.data?.signal?.burstMode
            ? `${response.data.signal.recommendedCadenceMinutes}m burst cadence`
            : 'standard cadence',
          workflow: 'Evolution',
          runId: response.data?.runId,
          signalLevel: response.data?.signal?.signalLevel,
          burstMode: response.data?.signal?.burstMode,
          viralPotential: response.data?.signal?.viralPotential,
        });
        setPreviewContent(JSON.stringify({
          signal: response.data?.signal,
          task: response.data?.task,
          snapshots: response.data?.snapshots?.map(snapshot => ({
            metricKey: snapshot.metricKey,
            status: snapshot.status,
            numericValue: snapshot.numericValue,
          })),
        }, null, 2));
        return;
      }

      const response = await ApiService.post<PlanResponse>('/api/ypp/generate', {
        target: 'global_domination',
        matrix_pivot: true,
        contentProvider,
        preferredPlatform,
        scheduledDate: scheduledDate || undefined,
        scheduledTime: scheduledTime || undefined,
      });
      setPlanMeta({
        predictedApv: response.data?.predicted_apv,
        planId: response.data?.plan_id,
        model: response.data?.content?.preferredPlatform || preferredPlatform,
        schedule: response.data?.content?.scheduledAtUtc || [scheduledDate, scheduledTime].filter(Boolean).join(' '),
        workflow: 'Legacy',
      });
      setPreviewContent(JSON.stringify(response.data?.content || {}, null, 2));
    } catch (e: any) {
      setError(e.message || 'Plan generation failed');
      setPlanMeta(null);
      setPreviewContent(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div data-testid="view-ignite" className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8">
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
            <Zap className="w-10 h-10 text-[#00ff00]" /> Ignite Panel V2
          </h1>
        </header>

        <div data-testid="ignite-control-panel" className="mb-6 grid grid-cols-1 md:grid-cols-5 gap-4 border border-[#00ff00]/20 bg-black/40 p-4">
          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><Cpu className="w-3 h-3" /> Workflow</span>
            <select
              data-testid="ignite-workflow-select"
              value={workflowMode}
              onChange={(event) => setWorkflowMode(event.target.value as 'legacy' | 'evolution')}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            >
              <option value="evolution">Evolution Loop</option>
              <option value="legacy">Legacy Plan</option>
            </select>
          </label>

          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><Cpu className="w-3 h-3" /> Plan Source</span>
            <select
              data-testid="ignite-content-provider-select"
              value={contentProvider}
              onChange={(event) => setContentProvider(event.target.value as 'AskStudio' | 'default')}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            >
              <option value="AskStudio">Ask Studio</option>
              <option value="default">Default Failover</option>
            </select>
          </label>

          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><Cpu className="w-3 h-3" /> Video Model</span>
            <select
              data-testid="ignite-model-select"
              value={preferredPlatform}
              onChange={(event) => setPreferredPlatform(event.target.value)}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            >
              <option value="geminigen">GeminiGen</option>
              <option value="googlevids">Google Vids</option>
              <option value="googleflow">Google Flow</option>
              <option value="veoapidirect">Veo API Direct</option>
              <option value="xiaoyunque">XiaoYunQue / SeeDance</option>
            </select>
          </label>

          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><CalendarClock className="w-3 h-3" /> Schedule Date</span>
            <input
              data-testid="ignite-schedule-date-input"
              type="date"
              value={scheduledDate}
              onChange={(event) => setScheduledDate(event.target.value)}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            />
          </label>

          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><CalendarClock className="w-3 h-3" /> Schedule Time</span>
            <input
              data-testid="ignite-schedule-time-input"
              type="time"
              value={scheduledTime}
              onChange={(event) => setScheduledTime(event.target.value)}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            />
          </label>
        </div>

        <button
          data-testid="ignite-generate-btn"
          data-loading={loading}
          onClick={handleGeneratePlan}
          disabled={loading}
          className="px-6 py-4 border border-[#00ff00] hover:bg-[#003300] disabled:opacity-50"
        >
          {loading ? 'GENERATING...' : 'GENERATE PLAN'}
        </button>
        {error && <div data-testid="ignite-error" className="mt-4 text-red-400">{error}</div>}
        {planMeta && (
          <div data-testid="ignite-apv-card" className="mt-4 grid gap-2 border border-[#00ff00]/20 bg-black/40 p-4 text-xs uppercase tracking-widest text-[#00aa00]">
            <div data-testid="ignite-plan-id">PLAN: {planMeta.planId || 'n/a'}</div>
            <div data-testid="ignite-workflow-mode">WORKFLOW: {planMeta.workflow || 'n/a'}</div>
            <div data-testid="ignite-run-id">RUN: {planMeta.runId || 'n/a'}</div>
            <div data-testid="ignite-predicted-apv">PREDICTED APV: {planMeta.predictedApv ?? 'n/a'}</div>
            <div data-testid="ignite-signal-level">SIGNAL: {planMeta.signalLevel || 'n/a'}</div>
            <div data-testid="ignite-burst-mode">BURST: {planMeta.burstMode ? 'ON' : 'OFF'}</div>
            <div data-testid="ignite-viral-potential">VIRAL POTENTIAL: {planMeta.viralPotential ?? 'n/a'}</div>
            <div data-testid="ignite-selected-model">MODEL: {planMeta.model || 'n/a'}</div>
            <div data-testid="ignite-selected-schedule">SCHEDULE: {planMeta.schedule || 'AI selected'}</div>
          </div>
        )}
        {previewContent && <pre data-testid="ignite-preview" className="mt-4 p-4 border border-[#00ff00]/20 bg-black/40 whitespace-pre-wrap">{previewContent}</pre>}
      </div>
    </div>
  );
};
