import React, { useState, useEffect } from 'react';
import { Calendar, Clock, Video, CheckCircle, Clock3, PlayCircle } from 'lucide-react';
import { ApiService } from '../services/apiService';

interface PlannedVideo {
    id: string;
    title: string;
    status: 'GENERATING' | 'GENERATED' | 'SCHEDULED' | 'PUBLISHED';
    scheduledDate?: string;
    scheduledTime?: string;
    videoUrl?: string;
}

export const PublishPlan: React.FC = () => {
    const [videos, setVideos] = useState<PlannedVideo[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // In a real app we'd fetch this from the backend database.
        // Since the API endpoints aren't fully wired yet, we mock some initial data.
        const fetchPlan = async () => {
            try {
                const res = await ApiService.get<{ data: PlannedVideo[] }>('/api/ypp/plan');
                setVideos(res.data);
            } catch (e) {
                // Mock data if API fails to load
                setVideos([
                    { id: '1', title: 'Wait! This AI Did Something IMPOSSIBLE', status: 'SCHEDULED', scheduledDate: '2026-03-01', scheduledTime: '10:00 AM', videoUrl: 'https://youtube.com/watch?placeholder' },
                    { id: '2', title: 'Warning! Don\'t ignore this new tech', status: 'GENERATING' },
                ]);
            } finally {
                setLoading(false);
            }
        };
        fetchPlan();

        // Auto-refresh every 10 seconds to catch state changes
        const interval = setInterval(fetchPlan, 10000);
        return () => clearInterval(interval);
    }, []);

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'GENERATING': return 'text-yellow-400 border-yellow-400';
            case 'GENERATED': return 'text-blue-400 border-blue-400';
            case 'SCHEDULED': return 'text-purple-400 border-purple-400 text-shadow-glow';
            case 'PUBLISHED': return 'text-[#00ff00] border-[#00ff00] text-shadow-glow-green';
            default: return 'text-gray-400 border-gray-400';
        }
    };

    const getStatusIcon = (status: string) => {
        switch (status) {
            case 'GENERATING': return <Clock className="w-4 h-4 animate-spin" />;
            case 'GENERATED': return <Video className="w-4 h-4" />;
            case 'SCHEDULED': return <Clock3 className="w-4 h-4 animate-pulse" />;
            case 'PUBLISHED': return <CheckCircle className="w-4 h-4" />;
            default: return <Video className="w-4 h-4" />;
        }
    };

    return (
        <div className="relative min-h-screen bg-[#030303] text-[#00ff00] font-mono p-4 pt-20 md:p-8 md:pt-20 overflow-hidden">

            <div className="max-w-6xl mx-auto relative z-20">
                <header className="border-b-2 border-[#00ff00]/30 pb-6 mb-8 flex justify-between items-end">
                    <div>
                        <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase text-transparent bg-clip-text bg-gradient-to-r from-[#00ff00] to-[#005500] flex items-center gap-4">
                            <Calendar className="w-10 h-10 text-[#00ff00]" />
                            Ask Studio Plan
                        </h1>
                        <p className="text-xs md:text-sm text-[#00aa00] mt-2 uppercase tracking-[0.3em] font-bold">
                            Automated Scheduling Matrix
                        </p>
                    </div>
                </header>

                <div className="bg-[#001100] border border-[#00ff00]/30 p-6 shadow-[0_0_15px_rgba(0,255,0,0.1)]">
                    <div className="flex justify-between items-center mb-6 border-b border-[#00ff00]/20 pb-4">
                        <h2 className="text-xl tracking-[0.2em] font-bold uppercase flex items-center gap-2">
                            <Video className="w-5 h-5 text-[#00aa00]" />
                            Mission Queue
                        </h2>
                    </div>

                    {loading ? (
                        <div className="text-center py-10 text-[#00aa00] animate-pulse">Syncing matrix data...</div>
                    ) : videos.length === 0 ? (
                        <div className="text-center py-10 text-[#005500]">No plans generated. Use Ignite Panel to manifest.</div>
                    ) : (
                        <div className="space-y-4">
                            {videos.map(video => (
                                <div key={video.id} className="border border-[#00ff00]/20 bg-[#020202] p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:border-[#00ff00]/50 transition-colors">
                                    <div className="flex-1">
                                        <h3 className="text-lg font-bold text-[#00ff00] tracking-tight">{video.title}</h3>
                                        <div className="text-xs text-[#00aa00] tracking-widest mt-1 flex gap-4">
                                            <span>ID: {video.id}</span>
                                            {video.scheduledDate && (
                                                <span className="flex items-center gap-1 text-purple-400">
                                                    <Calendar className="w-3 h-3" /> {video.scheduledDate} {video.scheduledTime}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-4">
                                        <div className={`px-3 py-1 border flex items-center gap-2 text-xs font-bold tracking-widest uppercase ${getStatusColor(video.status)}`}>
                                            {getStatusIcon(video.status)} {video.status}
                                        </div>
                                        {video.status === 'PUBLISHED' && video.videoUrl && (
                                            <a href={video.videoUrl} target="_blank" rel="noopener noreferrer" className="p-2 border border-[#00ff00] hover:bg-[#00ff00] hover:text-black transition-colors" title="View on YouTube">
                                                <PlayCircle className="w-4 h-4" />
                                            </a>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
