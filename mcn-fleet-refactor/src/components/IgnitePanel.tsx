import React, { useState } from 'react';
import { ApiService } from '../services/apiService';
import { Zap } from 'lucide-react';

interface PlanResponse {
  status: string;
  data: {
    predicted_apv: number;
    plan_id: string;
    action: string;
    content?: any;
  };
}

export const IgnitePanel: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleGeneratePlan = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await ApiService.post<PlanResponse>('/api/ypp/generate', {
        target: 'global_domination',
        matrix_pivot: true,
      });
      setPreviewContent(JSON.stringify(response.data?.content || {}, null, 2));
    } catch (e: any) {
      setError(e.message || 'Plan generation failed');
      setPreviewContent(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8">
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
            <Zap className="w-10 h-10 text-[#00ff00]" /> Ignite Panel V2
          </h1>
        </header>
        <button onClick={handleGeneratePlan} disabled={loading} className="px-6 py-4 border border-[#00ff00] hover:bg-[#003300] disabled:opacity-50">
          {loading ? 'GENERATING...' : 'GENERATE PLAN'}
        </button>
        {error && <div className="mt-4 text-red-400">{error}</div>}
        {previewContent && <pre className="mt-4 p-4 border border-[#00ff00]/20 bg-black/40 whitespace-pre-wrap">{previewContent}</pre>}
      </div>
    </div>
  );
};
