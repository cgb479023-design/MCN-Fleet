/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, {Suspense, lazy, useState} from 'react';
import {LayoutDashboard, Flame, CalendarClock, Activity} from 'lucide-react';
import {useGeminiVideoRelay} from './hooks/useGeminiVideoRelay';

const IgnitePanel = lazy(() =>
  import('./components/IgnitePanel').then(module => ({default: module.IgnitePanel})),
);
const FleetDashboard = lazy(() =>
  import('./components/FleetDashboard').then(module => ({default: module.FleetDashboard})),
);
const PublishPlan = lazy(() =>
  import('./components/PublishPlan').then(module => ({default: module.PublishPlan})),
);
const OpsDashboard = lazy(() =>
  import('./components/OpsDashboard').then(module => ({default: module.OpsDashboard})),
);

export default function App() {
  useGeminiVideoRelay();
  const [view, setView] = useState<'ignite' | 'fleet' | 'plan' | 'ops'>('ignite');
  const ActiveView =
    view === 'ignite' ? IgnitePanel : view === 'fleet' ? FleetDashboard : view === 'plan' ? PublishPlan : OpsDashboard;

  return (
    <div data-testid="app-shell" className="min-h-screen bg-[#030303] text-[#00ff00] font-mono">
      {/* Global Navigation */}
      <nav data-testid="global-nav" className="fixed top-0 left-0 right-0 p-3 md:p-4 z-50 flex flex-wrap justify-end gap-2 md:gap-4 bg-[#030303]/90 backdrop-blur-sm">
        <button
          data-testid="nav-ignite"
          data-nav-item="ignite"
          data-active={view === 'ignite'}
          aria-pressed={view === 'ignite'}
          onClick={() => setView('ignite')}
          className={`px-3 md:px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${
            view === 'ignite'
              ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]'
              : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'
          }`}
        >
          <Flame className="w-4 h-4" /> <span className="hidden sm:inline">Ignite</span>
        </button>
        <button
          data-testid="nav-fleet"
          data-nav-item="fleet"
          data-active={view === 'fleet'}
          aria-pressed={view === 'fleet'}
          onClick={() => setView('fleet')}
          className={`px-3 md:px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${
            view === 'fleet'
              ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]'
              : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" /> <span className="hidden sm:inline">Fleet</span>
        </button>
        <button
          data-testid="nav-plan"
          data-nav-item="plan"
          data-active={view === 'plan'}
          aria-pressed={view === 'plan'}
          onClick={() => setView('plan')}
          className={`px-3 md:px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${
            view === 'plan'
              ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]'
              : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'
          }`}
        >
          <CalendarClock className="w-4 h-4" /> <span className="hidden sm:inline">Plan</span>
        </button>
        <button
          data-testid="nav-ops"
          data-nav-item="ops"
          data-active={view === 'ops'}
          aria-pressed={view === 'ops'}
          onClick={() => setView('ops')}
          className={`px-3 md:px-4 py-2 border flex items-center gap-2 text-xs font-bold uppercase tracking-widest transition-colors ${
            view === 'ops'
              ? 'bg-[#003300] border-[#00ff00] text-[#00ff00]'
              : 'bg-black border-[#00ff00]/30 text-[#00aa00] hover:border-[#00ff00]/60'
          }`}
        >
          <Activity className="w-4 h-4" /> <span className="hidden sm:inline">Ops</span>
        </button>
      </nav>

      <Suspense
        fallback={
          <div
            data-testid="app-suspense-fallback"
            className="flex min-h-screen items-center justify-center px-6 pt-20 text-center"
          >
            <div className="border border-[#00ff00]/30 bg-black/70 px-6 py-4 text-xs font-bold uppercase tracking-[0.3em] text-[#00aa00]">
              Synchronizing interface...
            </div>
          </div>
        }
      >
        <div data-testid="view-container">
          <ActiveView />
        </div>
      </Suspense>
    </div>
  );
}