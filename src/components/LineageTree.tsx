import React from 'react';
import { Network, Zap } from 'lucide-react';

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

interface LineageTreeProps {
  channels: ChannelStatus[];
  viralHits: Set<string>;
}

export const LineageTree: React.FC<LineageTreeProps> = ({ channels, viralHits }) => {
  // Simple recursive tree rendering
  const renderNode = (channel: ChannelStatus, level: number = 0) => {
    const children = channels.filter(c => c.parentId === channel.id);
    const isViral = viralHits.has(channel.id);
    const isCombat = channel.lastUploadTime && (Date.now() - channel.lastUploadTime < 300000);

    let borderClass = 'border-[#00ff00]/30';
    let bgClass = 'bg-[#001100]/80';
    let textClass = 'text-[#00ff00]';

    if (isViral) {
      borderClass = 'border-yellow-500 golden-flash';
      bgClass = 'bg-yellow-900/20';
      textClass = 'text-yellow-400';
    } else if (isCombat) {
      borderClass = 'border-red-500 combat-pulse';
      bgClass = 'bg-red-900/20';
      textClass = 'text-red-400';
    } else if (channel.status === 'dead') {
      borderClass = 'border-gray-600';
      bgClass = 'bg-gray-900/50';
      textClass = 'text-gray-500';
    }

    return (
      <div key={channel.id} className="flex flex-col items-center relative">
        <div className={`border ${borderClass} ${bgClass} p-4 w-64 backdrop-blur-sm transition-all duration-500 relative z-10`}>
          <div className="flex justify-between items-start mb-2">
            <div>
              <div className={`text-[10px] tracking-widest ${textClass} opacity-80`}>{channel.id}</div>
              <div className={`text-sm font-bold uppercase ${textClass} truncate`}>{channel.name}</div>
            </div>
            {isViral && <Zap className="w-4 h-4 text-yellow-500 animate-pulse" />}
          </div>
          
          <div className="space-y-1 text-[10px]">
            <div className="flex justify-between">
              <span className="opacity-60">TIER</span>
              <span>{channel.survivalTier || 'UNKNOWN'}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-60">STATE</span>
              <span className="font-bold">{channel.lifecycleState || 'SLEEP'}</span>
            </div>
            {channel.geneticSoul && (
              <div className="mt-2 pt-2 border-t border-[#00ff00]/20 text-xs opacity-80 truncate" title={channel.geneticSoul}>
                🧬 {channel.geneticSoul}
              </div>
            )}
          </div>
        </div>

        {children.length > 0 && (
          <div className="flex gap-8 mt-8 relative">
            {/* Connecting lines */}
            <div className="absolute top-[-32px] left-1/2 w-[1px] h-8 bg-[#00ff00]/30 -translate-x-1/2"></div>
            <div className="absolute top-[-16px] left-[10%] right-[10%] h-[1px] bg-[#00ff00]/30"></div>
            
            {children.map(child => (
              <div key={child.id} className="relative pt-4">
                <div className="absolute top-[-16px] left-1/2 w-[1px] h-4 bg-[#00ff00]/30 -translate-x-1/2"></div>
                {renderNode(child, level + 1)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const rootNodes = channels.filter(c => !c.parentId);

  return (
    <div className="w-full overflow-x-auto py-8 min-h-[400px] flex justify-center items-start border border-[#00ff00]/20 bg-[#000a00]/50">
      <div className="flex gap-16">
        {rootNodes.map(root => renderNode(root))}
      </div>
    </div>
  );
};
