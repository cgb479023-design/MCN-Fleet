import { useState, useEffect, useRef } from 'react';

export interface AutoPivotState {
  action: string;
  targetTheme: string;
  weight: number;
  reason: string;
  trendScore: number | null;
  yppScore: number | null;
  timestamp: string | null;
}

const parsePivotFromLog = (level: string, message: string): AutoPivotState | null => {
  if (!message.includes('[PIVOT]')) return null;
  try {
    const jsonStr = message.replace('[PIVOT] ', '');
    const data = JSON.parse(jsonStr);
    return {
      action: data.action || 'UNKNOWN',
      targetTheme: data.targetTheme || '',
      weight: data.weight || 0,
      reason: data.reason || '',
      trendScore: data.trendScore ?? null,
      yppScore: data.yppScore ?? null,
      timestamp: new Date().toISOString()
    };
  } catch {
    return null;
  }
};

export const useAutoPivot = () => {
  const [pivot, setPivot] = useState<AutoPivotState | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const host = window.location.host;
      const wsUrl = `${protocol}//${host}/api/ws/logs`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[AutoPivot] WebSocket connected');
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'log' && data.message) {
            const parsed = parsePivotFromLog(data.level, data.message);
            if (parsed) {
              setPivot(parsed);
            }
          }
        } catch {
          // ignore parse failures
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        setTimeout(connect, 5000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  return { pivot, isConnected };
};
