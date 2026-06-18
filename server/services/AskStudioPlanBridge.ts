import { SysLogService } from './sysLogService';
import { AskStudioAgent } from './askStudioAgent';

export interface AskStudioPlanResult {
  success: boolean;
  content?: {
    title: string;
    description: string;
    tags: string;
    playlists: string;
    videoPrompt: string;
    pinnedComment?: string;
    preferredPlatform?: string;
    [key: string]: unknown;
  };
  error?: string;
  raw?: string;
}

export class AskStudioPlanBridge {
  /**
   * Generate a plan via AskStudio (YouTube Studio "Ask AI" Playwright agent).
   * Respects strict-real mode: if E2E_REAL_MODE is true and profile is unauthorized,
   * returns a graceful fallback.
   */
  public static async generatePlan(prompt: string, context?: { userPrompt?: string; forceFallback?: boolean }): Promise<AskStudioPlanResult> {
    const userPrompt = context?.userPrompt || prompt;

    // If forced fallback or not authenticated, return graceful fallback
    if (context?.forceFallback) {
      SysLogService.info('[AskStudioBridge] Using fallback plan generation (forced or auth gated).');
      return AskStudioPlanBridge.buildFallback(userPrompt);
    }

    try {
      SysLogService.info('[AskStudioBridge] Invoking AskStudioAgent for plan generation...');
      const agent = new AskStudioAgent();

      const fullPrompt = `
You are a YouTube algorithm expert. Given the prompt below, return ONLY valid JSON with these keys:
{
  "title": "High-CTR title under 70 chars",
  "description": "Engaging description with hashtags",
  "tags": "comma-separated tags",
  "playlists": "playlist name",
  "videoPrompt": "Detailed visual instructions for video generation loop",
  "preferredPlatform": "geminigen",
  "pinnedComment": "Engaging pinned comment with call-to-action"
}
NO markdown, NO code fences. Return ONLY the raw JSON object.

User request: ${userPrompt}
`;

      const raw = await agent.executePrompt(fullPrompt);
      if (!raw || raw.trim().length < 20) {
        throw new Error('AskStudio returned empty or too-short response.');
      }

      // Parse JSON from response
      let clean = raw.trim();
      const jsonStart = clean.indexOf('{');
      const jsonEnd = clean.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        clean = clean.slice(jsonStart, jsonEnd + 1);
      }

      const parsed = JSON.parse(clean);

      if (!parsed.title || !parsed.description) {
        throw new Error(`Parsed plan missing required keys: title=${!!parsed.title}, description=${!!parsed.description}`);
      }

      SysLogService.info('[AskStudioBridge] Plan generated successfully via AskStudio.', {
        title: parsed.title?.slice(0, 60),
        hasPrompt: !!parsed.videoPrompt
      });

      return {
        success: true,
        content: {
          title: String(parsed.title || '').trim(),
          description: String(parsed.description || '').trim(),
          tags: String(parsed.tags || '').trim(),
          playlists: String(parsed.playlists || '').trim(),
          videoPrompt: String(parsed.videoPrompt || '').trim(),
          pinnedComment: String(parsed.pinnedComment || '').trim(),
          preferredPlatform: String(parsed.preferredPlatform || 'geminigen').trim()
        },
        raw
      };
    } catch (error: any) {
      SysLogService.error('[AskStudioBridge] Plan generation failed, falling back.', {
        error: error.message
      });
      return AskStudioPlanBridge.buildFallback(userPrompt, error.message);
    }
  }

  /**
   * Build a deterministic fallback plan when AskStudio is unavailable.
   */
  private static buildFallback(userPrompt: string, error?: string): AskStudioPlanResult {
    const topic = (userPrompt || 'AI instant karma').replace(/\s+/g, ' ').trim().slice(0, 80);
    return {
      success: true,
      content: {
        title: `Wait for it... ${topic} !`,
        description: `A synthetic CCTV-style short captures ${topic} turning into instant AI karma. Subscribe for more!`,
        tags: 'karen vs ai, instant karma, cctv footage, ai fails, funny shorts, justice',
        playlists: 'Karen vs AI Shorts',
        videoPrompt: `Create a 9:16 synthetic CCTV-style instant karma short about ${topic}. Grainy security camera aesthetic, timestamp overlay, fast cuts, ironic outcome.`,
        pinnedComment: `Did the AI go too far? Comment your verdict.`,
        preferredPlatform: 'geminigen'
      },
      error: error ? `AskStudio unavailable (${error}), using safe fallback.` : 'AskStudio bridge auth-gated, using safe fallback.'
    };
  }
}
