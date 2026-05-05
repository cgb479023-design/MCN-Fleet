import { useEffect } from 'react';

interface GeminiVideoResultPayload {
  type?: string;
  manifestId?: string;
  source?: string;
  sourceUrl?: string;
  mimeType?: string;
  base64?: string;
  createdAt?: string;
}

const RESULT_TYPE = 'GEMINI_VIDEO_RESULT';

export function useGeminiVideoRelay(): void {
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.source !== window || event.data?.type !== RESULT_TYPE) return;

      const payload = event.data.payload as GeminiVideoResultPayload | undefined;
      if (!payload?.base64) return;

      let response: Response;
      try {
        response = await fetch('/api/extension/video-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (error) {
        console.error('[GeminiVideoRelay] failed to submit video payload', error);
        return;
      }

      if (!response.ok) {
        const body = await response.text();
        console.error('[GeminiVideoRelay] server rejected video payload', body);
        return;
      }

      window.postMessage(
        {
          type: 'GEMINI_VIDEO_RESULT_ACK',
          manifestId: payload.manifestId,
        },
        window.location.origin,
      );
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);
}
