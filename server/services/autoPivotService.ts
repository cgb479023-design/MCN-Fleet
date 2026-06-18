import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { TrendContextService } from './TrendContextService';

export interface PivotRecommendation {
  shouldPivot: boolean;
  targetTheme: string;
  weight: number;
  reason: string;
  promptOverride: string;
}

export interface PivotEvent {
  type: 'PIVOT_EVENT';
  action: 'PIVOT_RECOMMENDED' | 'PIVOT_EXECUTED' | 'STAY_COURSE';
  recommendation: PivotRecommendation;
  trendContext?: {
    topTrends: string[];
    alignmentScore: number;
  };
  yppContext?: {
    overallScore: number;
    viralStatus: string;
  };
  timestamp: string;
}

export class AutoPivotService {
  private static db = DatabaseService.getInstance();
  private static readonly CTR_THRESHOLD = 0.10;
  private static readonly YPP_PIVOT_THRESHOLD = 40;

  public static calculateCtrProxy(views: number, likes: number, comments: number): number {
    if (!views || views <= 0) return 0.0;
    const engagementRatio = (likes / views) * 0.8 + (comments / views) * 0.2;
    return parseFloat(Math.min(0.25, engagementRatio * 1.5).toFixed(6));
  }

  public static assessPivot(): PivotRecommendation {
    try {
      const db = this.db;
      const topThemeRow = db.prepare(`
        SELECT key, weight, sampleSize 
        FROM dfl_weights 
        WHERE key LIKE 'theme:%' AND sampleSize >= 3
        ORDER BY weight DESC 
        LIMIT 1
      `).get() as { key: string; weight: number; sampleSize: number } | undefined;

      if (!topThemeRow) {
        return {
          shouldPivot: false,
          targetTheme: '',
          weight: 0.0,
          reason: 'No historical theme weights found with sufficient samples.',
          promptOverride: ''
        };
      }

      const targetTheme = topThemeRow.key.replace('theme:', '');
      const weight = topThemeRow.weight;

      if (weight >= this.CTR_THRESHOLD) {
        SysLogService.info(`[AutoPivot] Strategic pivot recommended! Top performing theme "${targetTheme}" has weight ${weight.toFixed(4)} >= ${this.CTR_THRESHOLD}`, { pivotTarget: targetTheme });
        const promptOverride = this.generatePromptOverride(targetTheme);

        return {
          shouldPivot: true,
          targetTheme,
          weight,
          reason: `Theme "${targetTheme}" achieved performance weight of ${(weight * 100).toFixed(2)}%, exceeding the ${this.CTR_THRESHOLD * 100}% threshold.`,
          promptOverride
        };
      }

      return {
        shouldPivot: false,
        targetTheme,
        weight,
        reason: `Top theme is "${targetTheme}" with weight ${(weight * 100).toFixed(2)}% (below ${this.CTR_THRESHOLD * 100}% threshold).`,
        promptOverride: ''
      };
    } catch (error: any) {
      SysLogService.error('[AutoPivot] Failed to assess pivot recommendation', { error: error.message });
      return {
        shouldPivot: false,
        targetTheme: '',
        weight: 0.0,
        reason: `Error during assessment: ${error.message}`,
        promptOverride: ''
      };
    }
  }

  public static async assessWithAdvancedSignals(trendNiche?: string): Promise<PivotEvent> {
    const dflPivot = this.assessPivot();
    const timestamp = new Date().toISOString();

    // Trend alignment
    let trendContext: PivotEvent['trendContext'];
    try {
      const trendService = new TrendContextService();
      const ctx = await trendService.getContext(trendNiche || 'AI');
      trendContext = {
        topTrends: ctx.report.keywords.slice(0, 5),
        alignmentScore: Math.round(ctx.trendAlignment * 100)
      };
    } catch {
      trendContext = { topTrends: [], alignmentScore: 0 };
    }

    // YPP score from recent manifests
    let yppContext: PivotEvent['yppContext'];
    try {
      const latestRows = this.db.prepare(`
        SELECT title, status, lastError, youtubeStatus 
        FROM manifests 
        WHERE channelId = 'KAREN_AI' 
        ORDER BY timestamp DESC 
        LIMIT 5
      `).all() as any[];
      const failures = latestRows.filter(r => r.youtubeStatus === 'FAILED' || r.lastError).length;
      const recentFailureRatio = latestRows.length > 0 ? failures / latestRows.length : 0;
      const score = Math.max(20, 85 - recentFailureRatio * 100 - (dflPivot.shouldPivot ? 0 : 10));
      yppContext = {
        overallScore: Math.min(100, score),
        viralStatus: score > 85 ? 'Viral' : score > 60 ? 'Rising' : score > 30 ? 'Seeding' : 'Dormant'
      };
    } catch {
      yppContext = { overallScore: 50, viralStatus: 'Seeding' };
    }

    // Composite decision: pivot when DFL says pivot OR YPP is critically low
    const shouldPivot = dflPivot.shouldPivot || (yppContext.overallScore < this.YPP_PIVOT_THRESHOLD);
    const action: PivotEvent['action'] = dflPivot.shouldPivot ? 'PIVOT_RECOMMENDED' : 'STAY_COURSE';

    const event: PivotEvent = {
      type: 'PIVOT_EVENT',
      action,
      recommendation: dflPivot,
      trendContext,
      yppContext,
      timestamp
    };

    return event;
  }

  public static generatePromptOverride(theme: string): string {
    const uppercaseTheme = theme.toUpperCase();
    let instructions = `\n[CRITICAL PIVOT PROTOCOL TRIGGERED: ${uppercaseTheme}]\n`;
    instructions += `The system has auto-pivoted content generation to focus exclusively on the "${theme}" theme.\n`;

    const themeLower = theme.toLowerCase();
    if (themeLower.includes('cctv')) {
      instructions += '- ENFORCE visual aesthetic: grainy CCTV security camera footage, black-and-white or low-saturation.\n';
      instructions += '- ENFORCE overlay: camera timestamp (e.g., CAM 02, YYYY-MM-DD HH:MM:SS) in retro digital font.\n';
      instructions += '- ENFORCE conflict type: slapstick instant karma, silly mistakes, funny minor failures.\n';
    } else if (themeLower.includes('forensic')) {
      instructions += '- ENFORCE visual aesthetic: documentary presentation, macro zoom-ins, scan lines overlay.\n';
      instructions += '- ENFORCE overlay: investigation clues, forensic status text, scanner graphics.\n';
      instructions += '- ENFORCE conflict type: solving an anomaly, revealing hidden detail.\n';
    } else if (themeLower.includes('karma') || themeLower.includes('action')) {
      instructions += '- ENFORCE visual aesthetic: fast cuts, dynamic action angles, vertical shaking on impact.\n';
      instructions += '- ENFORCE overlay: comic-book style text popping or red exclamation marks.\n';
      instructions += '- ENFORCE conflict type: instant karma, human vs smart device, rapid reaction.\n';
    } else {
      instructions += `- ENFORCE visual style: dedicated features representing "${theme}" style.\n`;
      instructions += `- ENFORCE overlays optimized for "${theme}" themes.\n`;
    }

    instructions += 'Ensure title, description, and tags are tightly themed around this pivot.\n';
    return instructions;
  }
}

export class PivotBroadcaster {
  public static broadcast(event: PivotEvent) {
    SysLogService.log('INFO', '[PIVOT] ' + JSON.stringify({
      action: event.action,
      targetTheme: event.recommendation.targetTheme,
      weight: event.recommendation.weight,
      reason: event.recommendation.reason,
      trendScore: event.trendContext?.alignmentScore ?? null,
      yppScore: event.yppContext?.overallScore ?? null
    }), { pivotAction: event.action, pivotTarget: event.recommendation.targetTheme });
  }

  public static async runAssessment(route: string, niche?: string) {
    SysLogService.info(`[PivotBroadcaster] Running assessment from ${route}`);
    const event = await AutoPivotService.assessWithAdvancedSignals(niche);
    this.broadcast(event);
    return event;
  }
}
