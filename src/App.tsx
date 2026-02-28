/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState } from 'react';
import { IgnitePanel } from './components/IgnitePanel';
import { FleetDashboard } from './components/FleetDashboard';
import { PublishPlan } from './components/PublishPlan';
import { LayoutDashboard, Flame, CalendarClock } from 'lucide-react';

export default function App() {
  const [view, setView] = useState<'ignite' | 'fleet' | 'plan'>('ignite');

  return (
    <div className="min-h-screen bg-[#030303] text-[#00ff00] font-mono">
      {/* Global Navigation */}
      <nav className="fixed top-0 right-0 p-4 z-50 flex gap-4">
        <button
          onClick={() => setView('ignite')}
          className={`px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${view === 'ignite' ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]' : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'}`}
        >
          <Flame className="w-4 h-4" /> Ignite
        </button>
        <button
          onClick={() => setView('fleet')}
          className={`px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${view === 'fleet' ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]' : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'}`}
        >
          <LayoutDashboard className="w-4 h-4" /> Fleet
        </button>
        <button
          onClick={() => setView('plan')}
          className={`px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${view === 'plan' ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]' : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'}`}
        >
          <CalendarClock className="w-4 h-4" /> Plan
        </button>
      </nav>

      {view === 'ignite' ? <IgnitePanel /> : view === 'fleet' ? <FleetDashboard /> : <PublishPlan />}
    </div>
  );
}
