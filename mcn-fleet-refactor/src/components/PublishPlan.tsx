import React, { useEffect, useState } from 'react';
import { Calendar, Clock, AlertTriangle, PlayCircle, MessageSquare, Video, CheckCircle } from 'lucide-react';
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
  ownerCommentStatus?: string;
  preferredPlatform?: string;
  publishedAt?: number | null;
  retryCount?: number;
  lastError?: string | null;
}

export const PublishPlan: React.FC = () => {
  const [videos, setVideos] = useState<PlannedVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPlan = async () => {
      try {
        const res = await ApiService.get<{ data: PlannedVideo[] }>('/api/ypp/plan');
        setVideos(res.data || []);
        setError(null);
      } catch (e: any) {
        setError(e.message || 'Failed to load publish plan');
      } finally {
        setLoading(false);
      }
    };
    void fetchPlan();
    const interval = setInterval(fetchPlan, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden">
      <div className="max-w-6xl mx-auto relative z-20">
        <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8 flex justify-between items-end">
          <div>
            <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
              <Calendar className="w-10 h-10 text-[#00ff00]" />
              Publish Plan V2
            </h1>
            <p className="text-xs md:text-sm text-[#00aa00] mt-2 uppercase tracking-[0.3em] font-bold">
              Real queue state. No simulated fallback.
            </p>
          </div>
        </header>

        <div className="bg-[#001100] border border-[#00ff00]/30 p-6 shadow-[0_0_15px_rgba(0,255,0,0.1)]">
          {loading && <div className="text-center py-10 text-[#00aa00] animate-pulse">Syncing matrix data...</div>}
          {!loading && error && (
            <div className="border border-red-500/50 bg-red-950/40 text-red-300 p-4 mb-4 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> {error}
            </div>
          )}
          {!loading && !videos.length && !error && (
            <div className="text-center py-10 text-[#005500]">No live plans found.</div>
          )}

          <div className="space-y-4">
            {videos.map(video => (
              <div key={video.id} className="border border-[#00ff00]/20 bg-[#020202] p-4 hover:border-[#00ff00]/50 transition-colors">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex-1">
                    <h3 className="text-lg font-bold text-[#00ff00] tracking-tight">{video.title}</h3>
                    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#00aa00] tracking-widest">
                      <div>ID: {video.id}</div>
                      <div>STATUS: {video.status}</div>
                      <div>ENGINE: {video.preferredPlatform || 'n/a'}</div>
                      <div>YT: {video.youtubeStatus || 'n/a'}</div>
                      <div>PROCESSING: {video.processingStatus || 'n/a'}</div>
                      <div>OWNER COMMENT: {video.ownerCommentStatus || 'n/a'}</div>
                      <div>RETRIES: {video.retryCount ?? 0}</div>
                      <div>VIDEO ID: {video.youtubeVideoId || 'n/a'}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {video.youtubeUrl && (
                      <a href={video.youtubeUrl} target="_blank" rel="noopener noreferrer" className="p-2 border border-[#00ff00] hover:bg-[#00ff00] hover:text-black transition-colors" title="View on YouTube">
                        <PlayCircle className="w-4 h-4" />
                      </a>
                    )}
                    <div className="px-3 py-1 border border-[#00ff00]/30 text-xs font-bold tracking-widest uppercase flex items-center gap-2">
                      <Video className="w-4 h-4" /> {video.status}
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                  <div className="border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><Clock className="w-3 h-3" /> Schedule</div>
                    <div>{video.scheduledDate || 'n/a'} {video.scheduledTime || ''}</div>
                    <div className="text-xs text-[#00aa00]/80 mt-1">UTC: {video.scheduledAtUtc || 'n/a'}</div>
                  </div>
                  <div className="border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Publish</div>
                    <div>{video.publishedAt ? new Date(video.publishedAt).toLocaleString() : 'Pending'}</div>
                  </div>
                  <div className="border border-[#00ff00]/10 p-3 bg-black/20">
                    <div className="text-[#00aa00] text-xs uppercase tracking-widest mb-1 flex items-center gap-1"><MessageSquare className="w-3 h-3" /> Last Error</div>
                    <div className="text-red-300 text-xs break-words">{video.lastError || 'None'}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
