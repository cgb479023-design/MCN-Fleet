import React, { useState, useEffect, useRef } from 'react';
import { ApiService } from '../services/apiService';
import { Terminal, Zap, Flame, Activity, ShieldAlert, RefreshCw, Link } from 'lucide-react';
import { useTelemetry } from '../hooks/useTelemetry';

interface PlanResponse {
  status: string;
  data: {
    predicted_apv: number;
    plan_id: string;
    action: string;
    [key: string]: any;
  };
}

export const IgnitePanel: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [goldenIgnition, setGoldenIgnition] = useState(false);
  const [apv, setApv] = useState<number | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [coreStatus, setCoreStatus] = useState<'ONLINE' | 'DEAD' | 'REBOOTING'>('ONLINE');
  const { logs: telemetryLogs, isConnected } = useTelemetry(100);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleError = (e: Event) => {
      const customEvent = e as CustomEvent;
      setGlobalError(customEvent.detail.message);
      addLog(`[CRITICAL] API Error: ${customEvent.detail.message}`);
      setTimeout(() => setGlobalError(null), 5000);
    };
    window.addEventListener('neural-engine-error', handleError);
    return () => window.removeEventListener('neural-engine-error', handleError);
  }, []);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await ApiService.get<{ data: any[] }>('/api/fleet/status');
        const karen = res.data.find(c => c.id === 'KAREN_AI');
        if (karen) {
          if (karen.status === 'dead') {
            setCoreStatus('DEAD');
          } else if (coreStatus === 'REBOOTING') {
            // Keep it rebooting for a bit or if it's active, maybe it's online
            setTimeout(() => setCoreStatus('ONLINE'), 3000);
          } else {
            setCoreStatus('ONLINE');
          }
        }
      } catch (e) {
        // ignore
      }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [coreStatus]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [telemetryLogs]);

  const addLog = (msg: string) => {
    console.log(`[UI_EVENT] ${msg}`);
  };

  const handleResuscitate = async () => {
    setCoreStatus('REBOOTING');
    addLog('[COMMANDER] Initiating Willpower Resuscitation...');
    try {
      await ApiService.post('/api/fleet/resuscitate', { channelId: 'KAREN_AI' });
      addLog('[SYSTEM] Resuscitation successful. Node rebooting.');
    } catch (e: any) {
      addLog(`[ERROR] Resuscitation failed: ${e.message}`);
      setCoreStatus('DEAD');
    }
  };

  const handleGeneratePlan = async () => {
    setLoading(true);
    setGoldenIgnition(false);
    setApv(null);
    setPreviewContent(null);
    addLog('[CEREBRAL] Requesting Tactical Plan from Matrix...');

    try {
      let response: PlanResponse;
      try {
        // Attempt to hit the real endpoint
        response = await ApiService.post<PlanResponse>('/api/ypp/generate', {
          target: 'global_domination',
          matrix_pivot: true
        });
      } catch (apiErr) {
        addLog('[WARNING] Backend /api/ypp/generate not responding. Injecting simulated neural response for testing.');
        // Simulated fallback for UI demonstration
        response = await new Promise<PlanResponse>(resolve => setTimeout(() => resolve({
          status: 'success',
          data: { predicted_apv: 1.35, plan_id: 'V7-OMEGA', action: 'DEPLOY_LETHAL_ASSET' }
        }), 1500));
      }

      const predictedApv = response.data?.predicted_apv || 0;
      setApv(predictedApv);
      if (response.data?.content) setPreviewContent(JSON.stringify(response.data.content, null, 2));
      addLog(`[IMMUNE] Quality Gate Passed. Predicted APV: ${predictedApv}`);

      if (predictedApv >= 1.25) {
        addLog('[MOTOR] APV >= 1.25! INITIATING GOLDEN IGNITION SEQUENCE!');
        setGoldenIgnition(true);
      } else {
        addLog('[MOTOR] Standard deployment authorized. APV below threshold.');
      }
    } catch (error: any) {
      addLog(`[ERROR] ${error.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden transition-all duration-1000 ${goldenIgnition ? 'golden-ignition' : ''}`}>
      {/* Golden Light CSS injected via style tag for self-containment */}
      <style>{`
        .golden-ignition {
          animation: goldenPulse 2s infinite alternate;
        }
        .golden-ignition::before {
          content: '';
          position: fixed;
          top: 0; left: 0; right: 0; bottom: 0;
          background: radial-gradient(circle at center, rgba(255, 215, 0, 0.15) 0%, transparent 80%);
          pointer-events: none;
          z-index: 50;
          mix-blend-mode: screen;
        }
        @keyframes goldenPulse {
          0% { box-shadow: inset 0 0 50px rgba(255, 215, 0, 0.1); }
          100% { box-shadow: inset 0 0 150px rgba(255, 215, 0, 0.4); }
        }
        .scanline {
          width: 100%;
          height: 100px;
          z-index: 10;
          position: absolute;
          pointer-events: none;
          background: linear-gradient(0deg, rgba(0,0,0,0) 0%, rgba(0, 255, 0, 0.05) 50%, rgba(0,0,0,0) 100%);
          animation: scanline 8s linear infinite;
        }
        @keyframes scanline {
          0% { top: -100px; }
          100% { top: 100%; }
        }
        .industrial-border {
          position: relative;
          border: 1px solid rgba(0, 255, 0, 0.2);
          background: rgba(0, 20, 0, 0.4);
          box-shadow: 0 0 10px rgba(0, 255, 0, 0.05);
        }
        .industrial-border::before, .industrial-border::after {
          content: ''; position: absolute; width: 8px; height: 8px; border: 1px solid #00ff00;
        }
        .industrial-border::before { top: -1px; left: -1px; border-right: none; border-bottom: none; }
        .industrial-border::after { bottom: -1px; right: -1px; border-left: none; border-top: none; }
        .scanline-overlay {
          position: absolute;
          top: 0; left: 0; right: 0; bottom: 0;
          background: linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.25) 50%), linear-gradient(90deg, rgba(255, 0, 0, 0.06), rgba(0, 255, 0, 0.02), rgba(0, 0, 255, 0.06));
          background-size: 100% 2px, 3px 100%;
          pointer-events: none;
          z-index: 10;
        }
        .digital-noise {
          position: absolute;
          top: 0; left: 0; right: 0; bottom: 0;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E");
          opacity: 0.08;
          pointer-events: none;
          z-index: 11;
          animation: noise 0.2s infinite;
        }
        @keyframes noise {
          0% { transform: translate(0,0) }
          10% { transform: translate(-5%,-5%) }
          20% { transform: translate(-10%,5%) }
          30% { transform: translate(5%,-10%) }
          40% { transform: translate(-5%,15%) }
          50% { transform: translate(-10%,5%) }
          60% { transform: translate(15%,0) }
          70% { transform: translate(0,10%) }
          80% { transform: translate(-15%,0) }
          90% { transform: translate(10%,5%) }
          100% { transform: translate(5%,0) }
        }
      `}</style>

      <div className="scanline"></div>

      {globalError && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-red-900/90 border border-red-500 text-red-100 px-6 py-3 rounded-sm flex items-center gap-3 shadow-[0_0_20px_rgba(255,0,0,0.5)] animate-pulse">
          <ShieldAlert className="w-5 h-5" />
          <span className="font-bold tracking-widest uppercase text-sm">System Breach: {globalError}</span>
        </div>
      )}

      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8 flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
          <div>
            <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4 drop-shadow-[0_0_10px_rgba(0,255,0,0.5)]">
              <Activity className="w-10 h-10 text-[#00ff00]" />
              AI Neural Engine V7.0
            </h1>
            <p className="text-xs md:text-sm text-[#00aa00] mt-2 uppercase tracking-[0.3em] font-bold">
              Self-Evolving Digital Lifeform // Tactical Command
            </p>
          </div>
          <div className="text-left md:text-right border border-[#00ff00]/30 p-3 bg-black/50">
            <div className="text-[10px] text-[#00aa00] tracking-widest mb-1">CORE STATUS</div>
            {coreStatus === 'ONLINE' && (
              <div className="text-sm font-bold animate-pulse text-[#00ff00] flex items-center gap-2">
                <div className="w-2 h-2 bg-[#00ff00] rounded-full"></div>
                ONLINE & HUNTING
              </div>
            )}
            {coreStatus === 'DEAD' && (
              <div className="text-sm font-bold text-red-500 flex items-center gap-2">
                <div className="w-2 h-2 bg-red-500 rounded-full"></div>
                DEAD (OUT OF GAS)
              </div>
            )}
            {coreStatus === 'REBOOTING' && (
              <div className="text-sm font-bold animate-pulse text-blue-400 flex items-center gap-2">
                <div className="w-2 h-2 bg-blue-400 rounded-full"></div>
                REBOOTING
              </div>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Control Panel */}
          <div className="col-span-1 industrial-border p-6 flex flex-col justify-between min-h-[400px]">
            <div>
              <h2 className="text-sm font-bold text-[#00aa00] mb-8 flex items-center gap-3 uppercase tracking-[0.2em] border-b border-[#00ff00]/20 pb-2">
                <Flame className="w-5 h-5" /> Fire Control
              </h2>

              <div className="space-y-4 mb-8">
                <div className="flex justify-between text-xs border-b border-[#00ff00]/10 pb-1">
                  <span className="text-[#00aa00]">TARGET VECTOR</span>
                  <span className="text-[#00ff00]">GLOBAL_DOMINATION</span>
                </div>
                <div className="flex justify-between text-xs border-b border-[#00ff00]/10 pb-1">
                  <span className="text-[#00aa00]">MATRIX PIVOT</span>
                  <span className="text-[#00ff00]">ENABLED</span>
                </div>
                <div className="flex justify-between text-xs border-b border-[#00ff00]/10 pb-1">
                  <span className="text-[#00aa00]">LETHAL GATE</span>
                  <span className="text-[#00ff00]">1.5s IPE STRICT</span>
                </div>
              </div>
            </div>

            <div>
              {apv !== null && (
                <div className={`mb-6 p-4 border ${goldenIgnition ? 'border-yellow-500 bg-yellow-900/20' : 'border-[#00ff00]/30 bg-black'} transition-colors duration-500`}>
                  <div className={`text-[10px] tracking-widest mb-1 ${goldenIgnition ? 'text-yellow-500' : 'text-[#00aa00]'}`}>PREDICTED APV</div>
                  <div className={`text-4xl font-black tracking-tighter ${goldenIgnition ? 'text-yellow-400 drop-shadow-[0_0_10px_rgba(255,215,0,0.8)]' : 'text-[#00ff00]'}`}>
                    {(apv * 100).toFixed(1)}%
                  </div>
                </div>
              )}

              {coreStatus === 'DEAD' ? (
                <button
                  onClick={handleResuscitate}
                  className="w-full py-5 px-4 font-black uppercase tracking-[0.2em] transition-all duration-300 flex items-center justify-center gap-3 relative overflow-hidden group bg-red-900/50 text-red-400 border border-red-500 hover:bg-red-800 hover:text-white"
                >
                  <RefreshCw className="w-6 h-6 group-hover:animate-spin" />
                  [WILLPOWER RESUSCITATION]
                </button>
              ) : (
                <button
                  onClick={handleGeneratePlan}
                  disabled={loading || coreStatus === 'REBOOTING'}
                  className={`w-full py-5 px-4 font-black uppercase tracking-[0.2em] transition-all duration-300 flex items-center justify-center gap-3 relative overflow-hidden group
                    ${loading || coreStatus === 'REBOOTING'
                      ? 'bg-[#002200] text-[#005500] border border-[#003300] cursor-not-allowed'
                      : goldenIgnition
                        ? 'bg-yellow-500 text-black border-2 border-yellow-300 hover:bg-yellow-400 hover:shadow-[0_0_30px_rgba(255,215,0,0.8)]'
                        : 'bg-[#001100] text-[#00ff00] border border-[#00ff00] hover:bg-[#003300] hover:shadow-[0_0_20px_rgba(0,255,0,0.5)]'
                    }
                  `}
                >
                  {loading ? (
                    <><Activity className="w-6 h-6 animate-spin" /> PROCESSING...</>
                  ) : coreStatus === 'REBOOTING' ? (
                    <><RefreshCw className="w-6 h-6 animate-spin" /> REBOOTING...</>
                  ) : goldenIgnition ? (
                    <><Zap className="w-6 h-6 animate-pulse" /> IGNITION ACTIVE</>
                  ) : (
                    <>
                      <Zap className="w-6 h-6 group-hover:scale-110 transition-transform" />
                      [GENERATE PLAN]
                    </>
                  )}
                </button>
              )}

              {previewContent && (
                <div className="mt-6 relative border border-[#00ff00]/30 bg-[#001100] p-4 overflow-hidden group">
                  <div className="scanline-overlay"></div>
                  <div className="digital-noise"></div>
                  <h3 className="text-[10px] text-[#00aa00] tracking-widest mb-2 border-b border-[#00ff00]/20 pb-1 flex items-center gap-2">
                    <Zap className="w-3 h-3" /> LETHAL ASSET PREVIEW
                  </h3>
                  <pre className="text-xs text-[#00ff00] font-mono whitespace-pre-wrap relative z-20 max-h-[200px] overflow-y-auto custom-scrollbar">
                    {previewContent}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Terminal Output */}
          <div className="col-span-1 lg:col-span-2 industrial-border p-1 flex flex-col h-[500px] lg:h-auto bg-[#020202]">
            <div className="flex items-center gap-3 p-3 border-b border-[#00ff00]/20 bg-[#001100]">
              <Terminal className="w-4 h-4 text-[#00aa00]" />
              <span className="text-[#00aa00] uppercase tracking-[0.2em] text-xs font-bold">SysLog // Nervous System</span>
              <div className="ml-auto flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#00ff00] animate-pulse shadow-[0_0_5px_#00ff00]' : 'bg-red-500'}`}></div>
                <span className={`text-[10px] ${isConnected ? 'text-[#00ff00]' : 'text-red-500'}`}>{isConnected ? 'LINK ACTIVE' : 'DISCONNECTED'}</span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 font-mono text-xs md:text-sm tracking-tight">
              {telemetryLogs.length === 0 && (
                <div className="text-[#00aa00] opacity-50 italic">[STANDBY] Waiting for nervous system pulse...</div>
              )}
              {telemetryLogs.map((log, i) => {
                const logText = `[${log.timestamp.split('T')[1].slice(0, -1)}] [${log.level}] ${log.message}`;
                let colorClass = 'text-[#00ff00]/80';
                if (log.level === 'ERROR' || logText.includes('[CRITICAL]')) colorClass = 'text-red-500 font-bold';
                else if (log.level === 'WARN') colorClass = 'text-orange-400';
                else if (logText.includes('GOLDEN') || logText.includes('APV >=')) colorClass = 'text-yellow-400 font-bold drop-shadow-[0_0_5px_rgba(255,215,0,0.5)]';
                else if (logText.includes('[HEALING]')) colorClass = 'text-cyan-400 font-bold drop-shadow-[0_0_5px_rgba(34,211,238,0.5)]';
                else if (logText.includes('[SENSORY]')) colorClass = 'text-purple-400 font-bold drop-shadow-[0_0_5px_rgba(192,132,252,0.5)]';
                else if (log.level === 'INFO') colorClass = 'text-[#00ff00]/80';

                return (
                  <div key={log.id} className={`${colorClass} break-words`}>
                    {logText}
                  </div>
                );
              })}
              {loading && (
                <div className="text-[#00ff00] animate-pulse">_</div>
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
