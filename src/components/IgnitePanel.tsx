import React, { useState, useEffect, useRef } from 'react';
import { ApiService } from '../services/apiService';
import { CalendarClock, Cpu, Zap, Activity, Download, Sparkles } from 'lucide-react';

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
  const requestTimeoutMs = 95_000;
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
  const [workflowMode, setWorkflowMode] = useState<'legacy' | 'evolution' | 'youtube-short'>('evolution');
  const [contentProvider, setContentProvider] = useState<'AskStudio' | 'default' | 'strict-real'>('AskStudio');
  const [preferredPlatform, setPreferredPlatform] = useState('geminigen');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [coreStatus, setCoreStatus] = useState<'ONLINE' | 'DEAD' | 'REBOOTING'>('ONLINE');

  // --- Phase 4 visual optimization state ---
  const [thumbSubject, setThumbSubject] = useState('Angry Karen slamming automated register');
  const [thumbPreset, setThumbPreset] = useState<'cctv' | 'neon' | 'drama'>('cctv');
  const [thumbBanner, setThumbBanner] = useState('AI SNAPS BACK!');
  const [thumbLaser, setThumbLaser] = useState(true);
  const [thumbCaution, setThumbCaution] = useState(true);
  const [generatingThumb, setGeneratingThumb] = useState(false);
  const [thumbData, setThumbData] = useState<any>(null);

  const [titleInput, setTitleInput] = useState('Wait for it... Angry KAREN vs AI self-checkout snaps back instantly! 😱');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await ApiService.get<{ data: any[] }>('/api/fleet/status');
        const karen = res.data.find((c: any) => c.id === 'KAREN_AI');
        if (karen) {
          if (coreStatus !== 'REBOOTING' || karen.status !== 'dead') {
             setCoreStatus(karen.status === 'dead' ? 'DEAD' : 'ONLINE');
          }
        }
      } catch (e) {
        console.error('Failed to fetch status in IgnitePanel', e);
      }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [coreStatus]);

  const handleResuscitate = async () => {
    setCoreStatus('REBOOTING');
    try {
      await ApiService.post('/api/fleet/resuscitate', { channelId: 'KAREN_AI' });
    } catch (e: any) {
      setError(e.message || 'Resuscitate failed');
      setCoreStatus('DEAD');
    }
  };

  const handleGeneratePlan = async () => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      if (workflowMode === 'evolution') {
        const response = await ApiService.request<EvolutionResponse>('/api/evolution/closed-loop', {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            channelId: 'KAREN_AI',
            preferredPlatform,
            collectSense: true,
            createManifest: true,
            contentProviderSequence: contentProvider === 'AskStudio' ? ['AskStudio'] : undefined,
          }),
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
      setError(e.name === 'AbortError' ? 'Plan generation timed out; check PLAN for the latest queued manifest.' : e.message || 'Plan generation failed');
      setPlanMeta(null);
      setPreviewContent(null);
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  };

  // --- Phase 4 Visual Handlers ---
  const handleGenerateThumbnail = async () => {
    setGeneratingThumb(true);
    try {
      const response = await ApiService.post<{ data: any }>('/api/thumbnail/generate', {
        subject: thumbSubject,
        stylePreset: thumbPreset,
        bannerText: thumbBanner,
        laserCircle: thumbLaser,
        cautionStripe: thumbCaution
      });
      setThumbData(response.data);
    } catch (e) {
      console.error("Failed to generate thumbnail via backend presets", e);
    } finally {
      setGeneratingThumb(false);
    }
  };

  const handleDownloadThumbnail = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `viral_thumbnail_${Date.now()}.png`;
    link.href = dataUrl;
    link.click();
  };

  const handleLoadTitleFromPlan = () => {
    if (previewContent) {
      try {
        const parsed = JSON.parse(previewContent);
        if (parsed?.task?.title) {
          setTitleInput(parsed.task.title);
        } else if (parsed?.title) {
          setTitleInput(parsed.title);
        }
      } catch (e) {
        const match = previewContent.match(/"title"\s*:\s*"([^"]+)"/);
        if (match && match[1]) {
          setTitleInput(match[1]);
        }
      }
    }
  };

  // Render canvas graphic
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = thumbData?.palette || {
      bg: '#000000',
      neon: thumbPreset === 'neon' ? '#00ffff' : thumbPreset === 'drama' ? '#ff3300' : '#00ff00',
      warning: '#ffcc00',
      laser: thumbPreset === 'neon' ? '#ff00ff' : thumbPreset === 'drama' ? '#ffff00' : '#ff0055',
      text: '#ffffff'
    };

    const noiseIntensity = thumbData?.noiseIntensity ?? (thumbPreset === 'cctv' ? 0.38 : 0.15);
    const timestamp = thumbData?.timestamp || new Date().toISOString().replace('T', ' ').substring(0, 19);
    const scanlineSpacing = thumbData?.scanlineSpacing || 4;

    // 1. Solid background black layer
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, 640, 360);

    // 2. Grainy static noise CCTV overlay
    const imgData = ctx.getImageData(0, 0, 640, 360);
    const pix = imgData.data;
    for (let i = 0; i < pix.length; i += 4) {
      const noise = (Math.random() - 0.5) * noiseIntensity * 255;
      pix[i] = Math.max(0, Math.min(255, pix[i] + noise));
      pix[i+1] = Math.max(0, Math.min(255, pix[i+1] + noise));
      pix[i+2] = Math.max(0, Math.min(255, pix[i+2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);

    // 3. Grid scanlines
    ctx.strokeStyle = 'rgba(0, 255, 0, 0.06)';
    ctx.lineWidth = 1;
    for (let y = 0; y < 360; y += scanlineSpacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(640, y);
      ctx.stroke();
    }

    // 4. confrontation abstract graphics
    ctx.save();
    
    // Shopper outline vector representation
    ctx.strokeStyle = palette.text;
    ctx.lineWidth = 3.5;
    ctx.shadowBlur = 8;
    ctx.shadowColor = palette.text;
    ctx.beginPath();
    ctx.arc(170, 160, 32, 0, Math.PI * 2); // Head
    ctx.moveTo(170, 192);
    ctx.lineTo(170, 255); // Spinal Column
    ctx.lineTo(135, 295); // Left Leg
    ctx.moveTo(170, 255);
    ctx.lineTo(205, 295); // Right Leg
    ctx.moveTo(170, 205);
    ctx.lineTo(235, 185); // Aggressive forward punching arm
    ctx.stroke();

    // Central clash burst sparks
    ctx.strokeStyle = palette.laser;
    ctx.shadowColor = palette.laser;
    ctx.lineWidth = 4;
    ctx.beginPath();
    const centerX = 285, centerY = 180;
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 6) {
      const len = 18 + Math.random() * 22;
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(centerX + Math.cos(angle) * len, centerY + Math.sin(angle) * len);
    }
    ctx.stroke();

    // Robotic screen system checkout machine representation
    ctx.strokeStyle = palette.neon;
    ctx.shadowColor = palette.neon;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.rect(370, 120, 115, 135); // Cash Register screen casing
    ctx.moveTo(427, 255);
    ctx.lineTo(427, 295); // Stand
    ctx.lineTo(380, 295);
    ctx.lineTo(475, 295); // Stand base
    // Angry pixel screen eyes
    ctx.moveTo(395, 155);
    ctx.lineTo(420, 172);
    ctx.moveTo(455, 155);
    ctx.lineTo(430, 172);
    ctx.stroke();
    ctx.restore();

    // 5. Laser sight circles if enabled
    if (thumbLaser) {
      ctx.save();
      ctx.strokeStyle = palette.laser;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 8]);
      ctx.shadowBlur = 15;
      ctx.shadowColor = palette.laser;
      ctx.beginPath();
      ctx.arc(centerX, centerY, 55, 0, Math.PI * 2);
      ctx.arc(centerX, centerY, 95, 0, Math.PI * 2);
      ctx.stroke();
      // Target sights
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(centerX - 115, centerY);
      ctx.lineTo(centerX - 75, centerY);
      ctx.moveTo(centerX + 75, centerY);
      ctx.lineTo(centerX + 115, centerY);
      ctx.moveTo(centerX, centerY - 115);
      ctx.lineTo(centerX, centerY - 75);
      ctx.moveTo(centerX, centerY + 75);
      ctx.lineTo(centerX, centerY + 115);
      ctx.stroke();
      ctx.restore();
    }

    // 6. CCTV metadata
    ctx.fillStyle = palette.neon;
    ctx.font = 'bold 11px monospace';
    ctx.fillText('REC 🔴', 25, 35);
    ctx.fillText('CAM_04_SELFCHECKOUT_WEST', 25, 52);
    ctx.fillText(timestamp, 25, 69);
    ctx.fillText('1080p surveillance active', 465, 35);

    // 7. Caution Stripes if enabled
    if (thumbCaution) {
      ctx.fillStyle = palette.warning;
      ctx.fillRect(0, 0, 640, 11);
      ctx.fillRect(0, 349, 640, 11);
      
      ctx.fillStyle = '#000000';
      for (let x = -20; x < 660; x += 30) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 15, 0);
        ctx.lineTo(x, 11);
        ctx.lineTo(x - 15, 11);
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(x, 349);
        ctx.lineTo(x + 15, 349);
        ctx.lineTo(x, 360);
        ctx.lineTo(x - 15, 360);
        ctx.fill();
      }
    }

    // 8. Dynamic Hook text banner
    if (thumbBanner) {
      ctx.save();
      ctx.font = '900 45px Impact, sans-serif';
      ctx.textAlign = 'center';
      
      // Black background backing bar to maximize CTR
      ctx.fillStyle = palette.laser;
      ctx.shadowBlur = 12;
      ctx.shadowColor = palette.laser;
      ctx.fillRect(40, 280, 560, 55);

      // Huge font drop shadow
      ctx.fillStyle = '#000000';
      ctx.fillText(thumbBanner.toUpperCase(), 322, 325);

      // Main white contrast text
      ctx.fillStyle = '#ffffff';
      ctx.fillText(thumbBanner.toUpperCase(), 320, 323);
      ctx.restore();
    }

  }, [thumbSubject, thumbPreset, thumbBanner, thumbLaser, thumbCaution, thumbData]);

  // Title analysis engine
  const evaluateTitle = (title: string) => {
    const len = title.length;
    let lenStatus: 'good' | 'warn' | 'bad' = 'good';
    let lenTip = '';
    
    if (len >= 40 && len <= 70) {
      lenStatus = 'good';
      lenTip = 'Ideal mobile homepage viewport fit.';
    } else if (len > 70 && len <= 80) {
      lenStatus = 'warn';
      lenTip = 'Nearing truncation thresholds on small screens.';
    } else {
      lenStatus = 'bad';
      lenTip = 'Critical! Title will be cut off in feeds.';
    }

    const triggerWords = ["snaps", "karma", "instantly", "freaks out", "destroyed", "regrets", "exposed", "cops called", "fails", "angry", "screams", "caught", "insane", "revenge"];
    const foundTriggers = triggerWords.filter(word => title.toLowerCase().includes(word));
    
    const hasEmoji = /[\u{1F300}-\u{1FAFF}]/u.test(title);
    const hasSuspense = /wait|shocking|caught|instant|karma/i.test(title);
    const uppercaseWords = title.split(' ').filter(word => word.length > 2 && word === word.toUpperCase() && !/^[0-9]+$/.test(word));

    let grade = 'C';
    let recommendations: string[] = [];

    if (lenStatus === 'good' && foundTriggers.length >= 2 && hasEmoji && uppercaseWords.length > 0) {
      grade = 'A+';
    } else if (foundTriggers.length >= 1 && hasEmoji && len <= 80) {
      grade = 'A';
    } else if (foundTriggers.length >= 1 || hasEmoji) {
      grade = 'B';
    } else {
      grade = 'C-';
    }

    if (lenStatus === 'bad') recommendations.push('Reduce title length under 70 characters.');
    if (!hasEmoji) recommendations.push('Add an eye-catching emoji (e.g. 😱, 💀, 🤖) for mobile pattern-interrupt.');
    if (foundTriggers.length === 0) recommendations.push('Add provocative verbs/triggers (e.g., INSTANT KARMA, REGRETS, SNAPS).');
    if (uppercaseWords.length === 0) recommendations.push('CAPITALIZE key action triggers to draw immediate homepage gaze.');

    return {
      len,
      lenStatus,
      lenTip,
      foundTriggers,
      hasEmoji,
      hasSuspense,
      uppercaseWords,
      grade,
      recommendations
    };
  };

  const analysis = evaluateTitle(titleInput);

  return (
    <div data-testid="view-ignite" className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8">
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
            <Zap className="w-10 h-10 text-[#00ff00]" /> Ignite Panel V3
          </h1>
          <div className="flex items-center gap-4 mt-4">
            <div data-testid="ignite-core-status" className={`flex items-center gap-2 px-3 py-1 border ${coreStatus === 'ONLINE' ? 'border-[#00ff00] text-[#00ff00]' : 'border-red-500 text-red-500'} text-xs font-bold uppercase tracking-widest`}>
              <Activity className={`w-3 h-3 ${coreStatus === 'REBOOTING' ? 'animate-spin' : ''}`} />
              CORE: {coreStatus}
            </div>
            {coreStatus === 'DEAD' && (
              <button
                data-testid="ignite-resuscitate-btn"
                onClick={handleResuscitate}
                className="px-3 py-1 border border-red-500 text-red-500 hover:bg-red-950/30 text-xs font-bold uppercase tracking-widest"
              >
                RESUSCITATE
              </button>
            )}
          </div>
        </header>

        <div data-testid="ignite-control-panel" className="mb-6 grid grid-cols-1 md:grid-cols-5 gap-4 border border-[#00ff00]/20 bg-black/40 p-4">
          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><Cpu className="w-3 h-3" /> Workflow</span>
            <select
              data-testid="ignite-workflow-select"
              value={workflowMode}
              onChange={(event) => setWorkflowMode(event.target.value as 'legacy' | 'evolution' | 'youtube-short')}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            >
              <option value="evolution">Evolution Loop</option>
              <option value="legacy">Legacy Plan</option>
              <option value="youtube-short">YouTube Short</option>
            </select>
          </label>

          <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
            <span className="flex items-center gap-2"><Cpu className="w-3 h-3" /> Plan Source</span>
            <select
              data-testid="ignite-content-provider-select"
              value={contentProvider}
              onChange={(event) => setContentProvider(event.target.value as 'AskStudio' | 'default' | 'strict-real')}
              className="bg-black border border-[#00ff00]/30 p-3 text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
            >
              <option value="AskStudio">Ask Studio</option>
              <option value="default">Default Failover</option>
              <option value="strict-real">Strict Real Path</option>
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
              <option value="primary">Primary Engine</option>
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
          className="px-6 py-4 border border-[#00ff00] hover:bg-[#003300] disabled:opacity-50 font-bold tracking-widest uppercase text-sm"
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
        {previewContent && <pre data-testid="ignite-preview" className="mt-4 p-4 border border-[#00ff00]/20 bg-black/40 whitespace-pre-wrap text-xs text-[#00dd00]">{previewContent}</pre>}

        {/* Dynamic V3 Visual Optimization Grid */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6 pb-12">
          {/* AI Thumbnail Generator */}
          <div data-testid="thumbnail-generator-card" className="border border-[#00ff00]/30 bg-black/50 p-4 rounded shadow-[0_0_15px_rgba(0,255,0,0.05)]">
            <h2 className="text-xl font-bold uppercase tracking-widest text-[#00ff00] mb-4 flex items-center gap-2">
              <Sparkles className="w-5 h-5" /> AI Thumbnail CTR Engine
            </h2>
            <div className="space-y-4">
              <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
                <span>Conflict Subject</span>
                <input
                  type="text"
                  value={thumbSubject}
                  onChange={(e) => setThumbSubject(e.target.value)}
                  placeholder="e.g. Karen vs Checkout Screen"
                  className="bg-black border border-[#00ff00]/30 p-2.5 text-[#00ff00] text-xs focus:outline-none focus:border-[#00ff00]"
                />
              </label>

              <div className="grid grid-cols-2 gap-4">
                <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
                  <span>Visual Theme</span>
                  <select
                    value={thumbPreset}
                    onChange={(e) => setThumbPreset(e.target.value as any)}
                    className="bg-black border border-[#00ff00]/30 p-2.5 text-[#00ff00] text-xs focus:outline-none focus:border-[#00ff00]"
                  >
                    <option value="cctv">CCTV Nightvision</option>
                    <option value="neon">Cyberpunk Neon</option>
                    <option value="drama">Extreme Drama</option>
                  </select>
                </label>

                <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00]">
                  <span>Hook Text</span>
                  <input
                    type="text"
                    value={thumbBanner}
                    onChange={(e) => setThumbBanner(e.target.value)}
                    placeholder="e.g. AI SNAPS BACK!"
                    className="bg-black border border-[#00ff00]/30 p-2.5 text-[#00ff00] text-xs focus:outline-none focus:border-[#00ff00]"
                  />
                </label>
              </div>

              <div className="flex gap-6 items-center">
                <label className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#00aa00] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={thumbLaser}
                    onChange={(e) => setThumbLaser(e.target.checked)}
                    className="accent-[#00ff00] bg-black border border-[#00ff00]/30"
                  />
                  <span>Laser Overlay</span>
                </label>

                <label className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#00aa00] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={thumbCaution}
                    onChange={(e) => setThumbCaution(e.target.checked)}
                    className="accent-[#00ff00] bg-black border border-[#00ff00]/30"
                  />
                  <span>Caution Border</span>
                </label>
              </div>

              <div className="flex gap-4">
                <button
                  onClick={handleGenerateThumbnail}
                  disabled={generatingThumb}
                  className="px-4 py-2 border border-[#00ff00]/60 hover:bg-[#003300] disabled:opacity-50 text-xs font-bold uppercase tracking-widest"
                >
                  {generatingThumb ? 'ALIGNING PRESETS...' : 'REFRESH PRESETS'}
                </button>
                <button
                  data-testid="thumbnail-download-btn"
                  onClick={handleDownloadThumbnail}
                  className="px-4 py-2 border border-[#00ff00] bg-[#00ff00] text-black hover:bg-[#00cc00] font-bold text-xs uppercase tracking-widest flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5" /> Download PNG
                </button>
              </div>

              <div className="mt-4 border border-[#00ff00]/20 bg-black p-2 flex justify-center">
                <canvas
                  data-testid="thumbnail-canvas"
                  ref={canvasRef}
                  width={640}
                  height={360}
                  className="w-full aspect-video border border-[#00ff00]/30 bg-black shadow-[0_0_10px_rgba(0,255,0,0.1)]"
                />
              </div>
            </div>
          </div>

          {/* Emotional Title Analyzer */}
          <div data-testid="title-analyzer-card" className="border border-[#00ff00]/30 bg-black/50 p-4 rounded shadow-[0_0_15px_rgba(0,255,0,0.05)] flex flex-col justify-between">
            <div>
              <h2 className="text-xl font-bold uppercase tracking-widest text-[#00ff00] mb-4 flex items-center gap-2">
                <Sparkles className="w-5 h-5" /> Emotional Title Analyzer
              </h2>
              
              <div className="space-y-4">
                <div className="flex justify-between items-end">
                  <label className="grid gap-2 text-xs uppercase tracking-widest text-[#00aa00] flex-1 mr-4">
                    <span>Evaluate Title Pitch</span>
                    <input
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="Enter title here..."
                      className="bg-black border border-[#00ff00]/30 p-2.5 text-[#00ff00] text-xs focus:outline-none focus:border-[#00ff00]"
                    />
                  </label>
                  <button
                    data-testid="load-title-btn"
                    onClick={handleLoadTitleFromPlan}
                    className="px-3 py-2.5 border border-[#00ff00]/50 hover:bg-[#002200] text-xs font-bold uppercase tracking-widest h-[40px] flex items-center justify-center"
                    title="Load Title from active generated plan"
                  >
                    Load From Plan
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="border border-[#00ff00]/10 bg-black/40 p-2">
                    <div className="text-[10px] text-[#008800] uppercase tracking-widest">Length</div>
                    <div className={`text-base font-bold mt-1 ${analysis.lenStatus === 'good' ? 'text-green-400' : analysis.lenStatus === 'warn' ? 'text-yellow-400' : 'text-red-500'}`}>
                      {analysis.len} chars
                    </div>
                  </div>

                  <div className="border border-[#00ff00]/10 bg-black/40 p-2">
                    <div className="text-[10px] text-[#008800] uppercase tracking-widest">Triggers</div>
                    <div className="text-base font-bold mt-1 text-[#00ff00]">{analysis.foundTriggers.length} found</div>
                  </div>

                  <div className="border border-[#00ff00]/10 bg-black/40 p-2 flex flex-col justify-center items-center">
                    <div className="text-[10px] text-[#008800] uppercase tracking-widest">CTR Grade</div>
                    <div data-testid="title-grade-display" className="text-lg font-black text-[#00ff00] tracking-tighter">{analysis.grade}</div>
                  </div>
                </div>

                <div className="border border-[#00ff00]/10 bg-black/30 p-3 text-xs">
                  <div className="text-[#00aa00] uppercase tracking-widest font-bold mb-2">Detailed Report</div>
                  <div className="space-y-1.5 text-[#00dd00]">
                    <div>📐 <span className="text-[#00aa00]">Limit Test:</span> {analysis.lenTip}</div>
                    <div>🔥 <span className="text-[#00aa00]">Trigger Words:</span> {analysis.foundTriggers.length > 0 ? analysis.foundTriggers.map(w => w.toUpperCase()).join(', ') : 'None detected'}</div>
                    <div>🎭 <span className="text-[#00aa00]">Pattern Interrupt Emojis:</span> {analysis.hasEmoji ? 'YES (Active)' : 'NO (Missing)'}</div>
                    <div>⚡ <span className="text-[#00aa00]">Capitalized Focus Words:</span> {analysis.uppercaseWords.length > 0 ? analysis.uppercaseWords.join(', ') : 'None detected'}</div>
                    <div>🔮 <span className="text-[#00aa00]">Suspense Anchor:</span> {analysis.hasSuspense ? 'YES (High interest)' : 'NO'}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 border-t border-[#00ff00]/20 pt-4">
              <div className="text-xs uppercase tracking-widest text-[#00ff00] font-bold mb-2">Actionable Suggestions</div>
              {analysis.recommendations.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1.5 text-xs text-yellow-300">
                  {analysis.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-green-400">🎉 Title meets 100% of the YouTube Homepage recommendation algorithm constraints! Ready for viral upload.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

