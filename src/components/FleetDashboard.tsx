import React, { useState, useEffect } from 'react';
import { Activity, Radio, Plus, Zap, Network, Brain, Video, Rocket, Eye, Coins } from 'lucide-react';
import { ApiService } from '../services/apiService';
import { LineageTree } from './LineageTree';
import { useTelemetry, TelemetryLog } from '../hooks/useTelemetry';

interface ChannelStatus {
  id: string;
  name: string;
  niche: string;
  status: 'active' | 'paused' | 'error' | 'dead';
  survivalTier?: string;
  lastUploadTime?: number;
  parentId?: string;
  birthTime?: number;
  geneticSoul?: string;
  lifecycleState?: string;
}

interface LogEntry {
  id: string;
  text: string;
  isMedia?: boolean;
  mediaData?: string;
  mediaCaption?: string;
}

export const FleetDashboard: React.FC = () => {
  const [channels, setChannels] = useState<ChannelStatus[]>([]);
  const { logs, isConnected } = useTelemetry(50);
  const [viralHits, setViralHits] = useState<Set<string>>(new Set());

  // New Node State
  const [newUrl, setNewUrl] = useState('');
  const [newNiche, setNewNiche] = useState('Cyberpunk Tech Reviews');
  const [isAdding, setIsAdding] = useState(false);

  const fetchStatus = async () => {
    try {
      const res = await ApiService.get<{ data: ChannelStatus[] }>('/api/fleet/status');
      setChannels(res.data);
    } catch (e) {
      console.error("Failed to fetch fleet status", e);
    }
  };

  useEffect(() => {
    // Fetch initial fleet status
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000); // Poll every 5s for faster updates

    return () => {
      clearInterval(interval);
    };
  }, []);

  // Update viral hits and channel list based on new logs
  useEffect(() => {
    const lastLog = logs[logs.length - 1];
    if (!lastLog) return;

    // Detect viral hits for golden flash
    if (lastLog.message.includes('High Real APV detected') || lastLog.message.includes('Viral hit detected')) {
      const match = lastLog.message.match(/\[(ALPHA_\d+|NODE_\d+|KAREN_AI.*)\]/);
      if (match) {
        const channelId = match[1];
        setViralHits(prev => new Set(prev).add(channelId));
        setTimeout(() => {
          setViralHits(prev => {
            const next = new Set(prev);
            next.delete(channelId);
            return next;
          });
        }, 5000); // Flash for 5 seconds
      }
    }

    // Refresh channels if a new node is synchronized
    if (lastLog.message.includes('New Node Synchronized') || lastLog.message.includes('EVOLUTION: Sufficient funds')) {
      fetchStatus();
    }
  }, [logs]);

  const handleAddNode = async () => {
    if (!newUrl || !newNiche) return;

    setIsAdding(true);
    try {
      await ApiService.post('/api/fleet/add', {
        url: newUrl,
        niche: newNiche
      });
      setNewUrl('');
      // The websocket will trigger a refresh when the log arrives
    } catch (e) {
      console.error("Failed to add node", e);
    } finally {
      setIsAdding(false);
    }
  };

  // Find the primary node (KAREN_AI) for the lifecycle tracker
  const primaryNode = channels.find(c => c.id === 'KAREN_AI') || channels[0];
  const currentState = primaryNode?.lifecycleState || 'SLEEP';

  const renderLifeCycleStep = (state: string, icon: React.ReactNode, label: string, desc: string) => {
    const isActive = currentState === state;
    return (
      <div className={`flex items-center gap-4 p-3 border transition-all duration-500 ${isActive ? 'border-[#00ff00] bg-[#002200] shadow-[0_0_15px_rgba(0,255,0,0.3)]' : 'border-[#00ff00]/20 bg-black/50 opacity-60'}`}>
        <div className={`p-2 rounded-full ${isActive ? 'bg-[#00ff00] text-black animate-pulse' : 'bg-[#002200] text-[#00ff00]'}`}>
          {icon}
        </div>
        <div>
          <div className={`font-bold tracking-widest uppercase text-sm ${isActive ? 'text-[#00ff00]' : 'text-[#00aa00]'}`}>{label}</div>
          <div className="text-[10px] text-[#00aa00]">{desc}</div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#050505] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden relative">
      <style>{`
        .cyber-grid {
          background-size: 40px 40px;
          background-image: linear-gradient(to right, rgba(0, 255, 0, 0.05) 1px, transparent 1px),
                            linear-gradient(to bottom, rgba(0, 255, 0, 0.05) 1px, transparent 1px);
        }
        .golden-flash {
          animation: goldenFlash 1s infinite alternate;
        }
        @keyframes goldenFlash {
          0% { box-shadow: 0 0 10px rgba(255, 215, 0, 0.2), inset 0 0 10px rgba(255, 215, 0, 0.1); border-color: rgba(255, 215, 0, 0.5); }
          100% { box-shadow: 0 0 30px rgba(255, 215, 0, 0.8), inset 0 0 20px rgba(255, 215, 0, 0.4); border-color: rgba(255, 215, 0, 1); }
        }
        .combat-pulse {
          animation: combatPulse 2s infinite;
        }
        @keyframes combatPulse {
          0% { box-shadow: 0 0 0 0 rgba(255, 0, 0, 0.4); }
          70% { box-shadow: 0 0 0 10px rgba(255, 0, 0, 0); }
          100% { box-shadow: 0 0 0 0 rgba(255, 0, 0, 0); }
        }
        .scanline-img {
          position: relative;
          overflow: hidden;
        }
        .scanline-img::after {
          content: '';
          position: absolute;
          top: 0; left: 0; right: 0; bottom: 0;
          background: linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.25) 50%), linear-gradient(90deg, rgba(255, 0, 0, 0.06), rgba(0, 255, 0, 0.02), rgba(0, 0, 255, 0.06));
          background-size: 100% 2px, 3px 100%;
          pointer-events: none;
        }
      `}</style>

      <div className="absolute inset-0 cyber-grid pointer-events-none z-0"></div>

      <div className="relative z-10 max-w-7xl mx-auto">
        <header className="border-b border-[#00ff00]/30 pb-4 mb-8 flex justify-between items-end">
          <div>
            <h1 className="text-3xl font-black tracking-tighter uppercase flex items-center gap-3">
              <Radio className="w-8 h-8 animate-pulse" />
              MCN Fleet Command
            </h1>
            <p className="text-xs text-[#00aa00] tracking-[0.2em] mt-1">Holographic Matrix Dashboard // Phase 7.0</p>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-[#00aa00] tracking-widest">ACTIVE NODES</div>
            <div className="text-xl font-bold">{channels.filter(c => c.status === 'active').length} / {channels.length}</div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Matrix Grid / Lineage Tree */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            <div className="border border-[#00ff00]/30 bg-[#001100]/80 p-4 backdrop-blur-sm">
              <div className="flex items-center gap-2 mb-4 border-b border-[#00ff00]/20 pb-2">
                <Network className="w-4 h-4 text-[#00aa00]" />
                <h2 className="text-sm font-bold text-[#00aa00] uppercase tracking-[0.2em]">Evolutionary Lineage Map</h2>
              </div>
              <LineageTree channels={channels} viralHits={viralHits} />
            </div>

            {/* Add New Node Control Panel */}
            <div className="border border-[#00ff00]/30 bg-[#001100]/80 p-4 backdrop-blur-sm">
              <div className="flex items-center gap-2 mb-4 border-b border-[#00ff00]/20 pb-2">
                <Plus className="w-4 h-4 text-[#00aa00]" />
                <h2 className="text-sm font-bold text-[#00aa00] uppercase tracking-[0.2em]">Add New Node</h2>
              </div>

              <div className="flex flex-col md:flex-row gap-4 items-end">
                <div className="flex-1 w-full">
                  <label className="block text-[10px] text-[#00aa00] tracking-widest mb-1">CHANNEL URL</label>
                  <input
                    type="text"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://youtube.com/@new_channel"
                    className="w-full bg-black border border-[#00ff00]/30 p-2 text-sm text-[#00ff00] focus:outline-none focus:border-[#00ff00]"
                  />
                </div>
                <div className="flex-1 w-full">
                  <label className="block text-[10px] text-[#00aa00] tracking-widest mb-1">NICHE</label>
                  <select
                    value={newNiche}
                    onChange={(e) => setNewNiche(e.target.value)}
                    className="w-full bg-black border border-[#00ff00]/30 p-2 text-sm text-[#00ff00] focus:outline-none focus:border-[#00ff00] appearance-none"
                  >
                    <option value="Cyberpunk Tech Reviews">Cyberpunk Tech Reviews</option>
                    <option value="AI News & Updates">AI News & Updates</option>
                    <option value="Crypto Analysis">Crypto Analysis</option>
                    <option value="Digital Art & Design">Digital Art & Design</option>
                  </select>
                </div>
                <button
                  onClick={handleAddNode}
                  disabled={isAdding || !newUrl}
                  className={`w-full md:w-auto px-6 py-2 border font-bold uppercase tracking-widest transition-colors flex items-center justify-center gap-2
                    ${isAdding || !newUrl
                      ? 'bg-[#002200] border-[#003300] text-[#005500] cursor-not-allowed'
                      : 'bg-[#001100] border-[#00ff00] text-[#00ff00] hover:bg-[#003300] hover:shadow-[0_0_15px_rgba(0,255,0,0.4)]'
                    }`}
                >
                  {isAdding ? <Activity className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  {isAdding ? 'SYNCING...' : '点火激活'}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Life Cycle & Telemetry */}
          <div className="lg:col-span-1 flex flex-col gap-6">

            {/* Life Cycle Tracker */}
            <div className="border border-[#00ff00]/30 bg-[#000a00]/90 backdrop-blur-md flex flex-col">
              <div className="p-3 border-b border-[#00ff00]/30 flex items-center gap-2 bg-[#001a00]">
                <Activity className="w-4 h-4" />
                <span className="text-xs font-bold tracking-widest uppercase">Life Cycle Tracker ({primaryNode?.id || 'NO_NODE'})</span>
              </div>
              <div className="p-4 flex flex-col gap-2">
                {renderLifeCycleStep('THINK', <Brain className="w-5 h-5" />, 'Think', '正在计算新基因 (GPT-4.6 Processing)')}
                {renderLifeCycleStep('RENDER', <Video className="w-5 h-5" />, 'Render', '正在物理合成素材 (Rendering...)')}
                {renderLifeCycleStep('IGNITE', <Rocket className="w-5 h-5" />, 'Ignite', '正在突破物理门禁 (Uploading to YT)')}
                {renderLifeCycleStep('SENSORY', <Eye className="w-5 h-5" />, 'Sensory', '正在抓取真实表现 (Capturing Data)')}
                {renderLifeCycleStep('HARVEST', <Coins className="w-5 h-5" />, 'Harvest', '收益已入主权钱包 (Credits Earned)')}
              </div>
            </div>

            {/* Live Telemetry Stream */}
            <div className="border border-[#00ff00]/30 bg-[#000a00]/90 backdrop-blur-md flex flex-col flex-1 min-h-[400px]">
              <div className="p-3 border-b border-[#00ff00]/30 flex items-center gap-2 bg-[#001a00]">
                <Activity className="w-4 h-4" />
                <span className="text-xs font-bold tracking-widest uppercase">Live Telemetry Stream</span>
                <div className="ml-auto flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#00ff00] animate-pulse shadow-[0_0_5px_#00ff00]' : 'bg-red-500'}`}></div>
                  <span className={`text-[10px] ${isConnected ? 'text-[#00ff00]' : 'text-red-500'}`}>{isConnected ? 'LINK ACTIVE' : 'DISCONNECTED'}</span>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[10px] md:text-xs">
                {logs.length === 0 ? (
                  <div className="opacity-50 italic">Waiting for telemetry...</div>
                ) : (
                  logs.map((log) => {
                    if (log.isMedia) {
                      return (
                        <div key={log.id} className="border border-[#00ff00]/30 bg-[#001100] p-2">
                          <div className="text-[#00ff00] mb-2 font-bold">{log.message}</div>
                          <div className="scanline-img border border-[#00ff00]/50">
                            <img src={`data:image/png;base64,${log.mediaData}`} alt="Media Ghost" className="w-full h-auto opacity-80 mix-blend-screen" />
                          </div>
                        </div>
                      );
                    }

                    const logText = `[${log.timestamp.split('T')[1].slice(0, -1)}] [${log.level}] ${log.message}`;
                    let color = 'text-[#00ff00]/70';
                    if (log.level === 'ERROR') color = 'text-red-500';
                    else if (log.level === 'WARN') color = 'text-orange-400';
                    else if (logText.includes('🧬')) color = 'text-cyan-400 font-bold';
                    else if (logText.includes('⚡')) color = 'text-yellow-400 font-bold';

                    return <div key={log.id} className={`${color} break-words font-mono`}>{logText}</div>;
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
