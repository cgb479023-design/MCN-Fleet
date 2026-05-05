import { useState, useEffect, useRef } from 'react';

export interface TelemetryLog {
    id: string;
    timestamp: string;
    level: string;
    message: string;
    context?: any;
    isMedia?: boolean;
    mediaData?: string;
    mediaCaption?: string;
}

export const useTelemetry = (maxLogs: number = 50) => {
    const [logs, setLogs] = useState<TelemetryLog[]>([]);
    const [isConnected, setIsConnected] = useState(false);
    const wsRef = useRef<WebSocket | null>(null);

    useEffect(() => {
        const connect = () => {
            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const host = window.location.host;
            const wsUrl = `${protocol}//${host}/api/ws/logs`;

            console.log(`[Telemetry] Connecting to ${wsUrl}...`);
            const ws = new WebSocket(wsUrl);
            wsRef.current = ws;

            ws.onopen = () => {
                console.log('[Telemetry] Linked to Nervous System.');
                setIsConnected(true);
            };

            ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    const logId = Math.random().toString(36).substr(2, 9);

                    const newLog: TelemetryLog = {
                        id: logId,
                        timestamp: data.timestamp || new Date().toISOString(),
                        level: data.level || 'INFO',
                        message: data.message || '',
                        context: data.context
                    };

                    // Handle [MEDIA] ghosting
                    if (data.message && data.message.includes('[MEDIA]')) {
                        const parts = data.message.split('| DATA:');
                        const captionPart = parts[0];
                        const base64Part = parts[1];

                        newLog.isMedia = true;
                        newLog.mediaData = base64Part;
                        newLog.mediaCaption = captionPart;
                    }

                    setLogs(prev => [...prev.slice(-(maxLogs - 1)), newLog]);
                } catch (e) {
                    console.error('[Telemetry] Parse Error:', e);
                }
            };

            ws.onclose = () => {
                console.warn('[Telemetry] Connection Severed. Reconnecting in 3s...');
                setIsConnected(false);
                setTimeout(connect, 3000);
            };

            ws.onerror = (err) => {
                console.error('[Telemetry] Protocol Error:', err);
                ws.close();
            };
        };

        connect();

        return () => {
            if (wsRef.current) {
                wsRef.current.close();
            }
        };
    }, [maxLogs]);

    return { logs, isConnected };
};
