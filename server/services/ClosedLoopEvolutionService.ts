import crypto from 'crypto';
import { AIProviderFactory } from './AIProviderFactory';
import { AskStudioAgent } from './askStudioAgent';
import { DatabaseService } from './databaseService';
import { DailyPublishScheduler } from './DailyPublishScheduler';
import { GenomeFitnessService } from './GenomeFitnessService';
import { GenomeSelectorService, RankedGene } from './GenomeSelectorService';
import { RetentionGenome, RetentionGenomeService } from './RetentionGenomeService';
import { ShortsMetadataContractService } from './ShortsMetadataContractService';
import { SovereignProofService } from './SovereignProofService';
import { SysLogService } from './sysLogService';
import { ViralProtocolSpec, ViralProtocolValidator } from './ViralProtocolValidator';
import { ViralGeneticService } from './viralGeneticService';

export type SenseMetricKey =
  | 'yppSprint'
  | 'channelOverview'
  | 'videoPerformance'
  | 'trafficAudience'
  | 'engagementComments'
  | 'superPlan';

export type SignalLevel = 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME';

export interface SenseMetricSpec {
  key: SenseMetricKey;
  label: string;
  priority: number;
  askStudioPrompt: string;
}

export interface NormalizedSenseSnapshot {
  metricKey: SenseMetricKey;
  rawResponse: string;
  cleanText: string;
  values: Record<string, number | string | boolean>;
  numericValue: number | null;
  status: 'COLLECTED' | 'PLACEHOLDER' | 'EMPTY';
}

export interface DecisionSignal {
  signalLevel: SignalLevel;
  burstMode: boolean;
  apv: number;
  rewatchRatio: number;
  firstHourVelocity: number;
  vphBaselineRatio: number;
  shortsFeedShare: number;
  viralPotential: number;
  recommendedCadenceMinutes: number;
  burstUntil: string | null;
  burstExitVphBaselineRatio: number;
  lifecycleStage: 'SEEDING' | 'VIRAL' | 'UNKNOWN';
  goldenHoursUTC: string | null;
  reachEfficiency: number | null;
  reason: string;
}

export interface EvolutionTask {
  title: string;
  description: string;
  pinnedComment: string;
  preferredPlatform: string;
  videoPrompt: string;
  tags: string[];
  playlists: string[];
  alteredContent: 'YES';
  scheduledDate: string | null;
  scheduledTime: string | null;
  viralProtocol: ViralProtocolSpec;
}

export interface EvolutionFeedbackContext {
  niche: string;
  selectedGene: RankedGene | null;
  failureTags: string[];
  failureSummary: string;
  retentionGenome: RetentionGenome;
  retentionDirective: string;
  rankedGenes: Array<Pick<RankedGene, 'id' | 'sourceChannel' | 'apv' | 'keywords' | 'selectionScore' | 'retentionScore' | 'fitnessStatus'>>;
}

export interface RunClosedLoopOptions {
  channelId?: string;
  preferredPlatform?: string;
  contentProviderSequence?: Array<'Arena' | 'Gemini' | 'AskStudio'>;
  senseResponses?: Partial<Record<SenseMetricKey, string>>;
  rawPlan?: string;
  collectSense?: boolean;
  createManifest?: boolean;
}

export class ClosedLoopEvolutionService {
  private static readonly baseTags = ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'];
  private static readonly defaultPlaylists = ['Karen vs AI Shorts', 'Instant Karma Fails'];
  private static readonly sensePromptTimeoutMs = ClosedLoopEvolutionService.envTimeout('CLOSED_LOOP_SENSE_TIMEOUT_MS', 20_000);
  private static readonly planPromptTimeoutMs = ClosedLoopEvolutionService.envTimeout('CLOSED_LOOP_PLAN_TIMEOUT_MS', 30_000);
  private static readonly thresholds = {
    apvExtreme: 0.7,
    vphExtremeBaselineRatio: 2.0,
    shortsFeedExtreme: 0.9,
    rewatchExtreme: 1.0,
    burstCadenceMinutes: 120,
    highCadenceMinutes: 360,
    normalCadenceMinutes: 720,
    burstDurationHours: 48,
    burstExitVphBaselineRatio: 1.5
  };

  private static envTimeout(name: string, fallbackMs: number): number {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallbackMs;
  }

  public static readonly senseMetrics: SenseMetricSpec[] = [
    {
      key: 'channelOverview',
      label: 'Channel Overview & Growth Velocity',
      priority: 1,
      askStudioPrompt: `Return JSON ONLY. Analyze "Growth Velocity" (Views, Subs, AVD). Diagnose stage: "SEEDING" or "VIRAL". 
Required JSON: {"views": number, "subscribersDelta": number, "avdSeconds": number, "lifecycleStage": "SEEDING"|"VIRAL"}`
    },
    {
      key: 'videoPerformance',
      label: 'Video Performance & Viral Signals',
      priority: 2,
      askStudioPrompt: `Return JSON ONLY. Extract "Algorithm Score" for recent videos. Identify "Viral Signals" (APV > 100%).
Required JSON: {"algorithmScore": number, "viralSignals": string[], "hasExtremeApv": boolean, "apv": number}`
    },
    {
      key: 'trafficAudience',
      label: 'Traffic & Golden Hours',
      priority: 3,
      askStudioPrompt: `Return JSON ONLY. Identify "Golden Hours" (UTC). Verify if Shorts Feed > 90%.
Required JSON: {"goldenHoursUTC": "HH:MM", "shortsFeedShare": number, "firstHourVelocity": number}`
    },
    {
      key: 'engagementComments',
      label: 'Engagement & Social Proof',
      priority: 4,
      askStudioPrompt: `Return JSON ONLY. Analyze "Social Proof Multipliers" (Like Rate, Sentiment) and Audience Demand.
Required JSON: {"socialProofMultiplier": number, "likeRate": number, "audienceDemand": string, "sentiment": "POSITIVE"|"NEUTRAL"|"NEGATIVE"}`
    },
    {
      key: 'yppSprint',
      label: 'YPP Sprint Alignment',
      priority: 5,
      askStudioPrompt: `Return JSON ONLY. Provide a quick Shorts-algorithm alignment score based on recent performance and explain the top constraint.
Required JSON: {"yppSprintScore": number, "monetizationReadiness": number, "constraint": string}`
    },
    {
      key: 'superPlan',
      label: 'Sovereign Super Plan',
      priority: 6,
      askStudioPrompt: `Return JSON ONLY. Role: YouTube Growth Lead. Objective: Based on the full analytics of this channel, generate a 24/7 autonomous video publication plan for the next 24 hours that strictly follows the "7-Point Viral Protocol". 

# 7-Point Viral Protocol (MANDATORY):
1. Hook < 0.8s.
2. Pattern interrupt @ 1.2s.
3. Max shot duration < 2.5s.
4. Payoff between 4.5s - 7.5s.
5. Perfect seamless loop closure (Match exit/entry frames).
6. Aesthetic: CCTV footage/Security camera/Grainy industrial style.
7. Conflict: Human vs Machine / Technical Failure.

# Required JSON Output:
{
  "title": "Viral title < 80 chars",
  "description": "Engaging description with hashtags",
  "pinnedComment": "Question to trigger comments/rewatches",
  "videoPrompt": "Detailed visual prompt for AI video generation",
  "viralProtocol": {
    "hook": "string",
    "patternInterrupt": "string",
    "maxShotDuration": "string",
    "payoffStart": "string",
    "payoffEnd": "string",
    "seamlessLoop": "string"
  },
  "tags": ["string"],
  "playlists": ["Karen vs AI Shorts", "Instant Karma Fails"],
  "alteredContent": "YES",
  "scheduledDate": "YYYY-MM-DD",
  "scheduledTime": "HH:MM"
}`
    }
  ];

  private db = DatabaseService.getInstance();
  private viralGenetic = new ViralGeneticService();
  private genomeFitness = new GenomeFitnessService();
  private genomeSelector = new GenomeSelectorService();
  private retentionGenome = new RetentionGenomeService();

  public getSenseQueue(): SenseMetricSpec[] {
    return [...ClosedLoopEvolutionService.senseMetrics].sort((a, b) => a.priority - b.priority);
  }

  public async runClosedLoop(options: RunClosedLoopOptions = {}) {
    const channelId = options.channelId || 'KAREN_AI';
    const preferredPlatform = options.preferredPlatform || process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen';
    const runId = `EVOLVE_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    this.db.prepare(`
      INSERT INTO evolution_runs (
        id, channelId, layer, status, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(runId, channelId, 'SENSE', 'RUNNING', Date.now(), Date.now());

    try {
      const snapshots = await this.collectSenseLayer(runId, channelId, options);
      const signal = this.evaluateDecisionSignals(snapshots);
      this.updateRun(runId, {
        layer: 'DECIDE',
        status: 'RUNNING',
        signalLevel: signal.signalLevel,
        burstMode: signal.burstMode ? 1 : 0,
        apv: signal.apv,
        rewatchRatio: signal.rewatchRatio,
        viralPotential: signal.viralPotential,
        recommendedCadenceMinutes: signal.recommendedCadenceMinutes,
        summaryJson: JSON.stringify({ signal, snapshots })
      });

      const feedback = this.buildFeedbackContext(channelId, snapshots, signal);
      const rawPlan = options.rawPlan
        ?? await this.generatePlan(signal, snapshots, preferredPlatform, feedback, options.contentProviderSequence);
      const task = this.applyFeedbackToTask(
        this.parseAndConstrainPlan(rawPlan, { preferredPlatform, signal }),
        feedback
      );
      const manifestId = options.createManifest === false ? null : this.insertManifest(channelId, task, signal, feedback);

      this.updateRun(runId, {
        layer: 'ACT',
        status: 'QUEUED',
        manifestId,
        summaryJson: JSON.stringify({ signal, task, feedback, manifestId })
      });

      await this.performPingPongVerification(runId, channelId, snapshots, task);

      return { runId, signal, task, feedback, manifestId, snapshots };
    } catch (error: any) {
      this.updateRun(runId, {
        status: 'FAILED',
        lastError: error.message,
        updatedAt: Date.now()
      });
      throw error;
    }
  }

  public normalizeAskStudioResponse(metricKey: SenseMetricKey, rawResponse: string): NormalizedSenseSnapshot {
    const cleanText = this.cleanAskStudioText(rawResponse);
    if (!cleanText) {
      return { metricKey, rawResponse, cleanText, values: {}, numericValue: null, status: 'EMPTY' };
    }

    const placeholder = /not enough data|no data|unavailable|placeholder|n\/a|--/i.test(cleanText);
    const values = this.extractValues(cleanText);
    const numericValue = this.pickPrimaryValue(metricKey, values);

    return {
      metricKey,
      rawResponse,
      cleanText,
      values,
      numericValue,
      status: placeholder && Object.keys(values).length === 0 ? 'PLACEHOLDER' : 'COLLECTED'
    };
  }

  public alertSenseSignals(snapshots: NormalizedSenseSnapshot[]): void {
    const signal = this.evaluateDecisionSignals(snapshots);
    SysLogService.info(`[ClosedLoopEvolution] Signal Analyzed: ${signal.signalLevel} | Potential: ${signal.viralPotential} | Reason: ${signal.reason}`);
  }

  public evaluateDecisionSignals(snapshots: NormalizedSenseSnapshot[]): DecisionSignal {
    const merged = snapshots.reduce<Record<string, number | string | boolean>>((acc, snapshot) => {
      Object.assign(acc, snapshot.values);
      if (typeof snapshot.numericValue === 'number') {
        acc[snapshot.metricKey] = snapshot.numericValue;
      }
      return acc;
    }, {});

    // [Step 2: Decide] Calculate S-Tier Metrics
    const firstHourVelocity = this.asNumber(merged.firstHourVelocity ?? merged.firstHourViewsMedian ?? merged.views, 0);
    const firstHourVelocityBaseline = this.asNumber(merged.firstHourVelocityBaseline ?? merged.vphBaseline ?? 0, 0);
    const explicitVphBaselineRatio = this.asNumber(merged.vphBaselineRatio ?? merged.velocityRatio, 0);
    const vphBaselineRatio = firstHourVelocityBaseline > 0
      ? firstHourVelocity / firstHourVelocityBaseline
      : explicitVphBaselineRatio || 1.0;

    const averageViewPercentage = this.asNumber(merged.averageViewPercentage ?? merged.apv ?? 45, 45);
    const apv = this.asNumber(merged.apv, averageViewPercentage / 100);
    const rewatchRatio = this.asNumber(merged.rewatchRatio ?? merged.loopsPerViewer, 0.1);
    const shortsFeedShare = this.normalizeRatio(this.asNumber(merged.ShortsFeedShare ?? merged.shortsFeedShare, 0));
    
    // Algorithm Score synthesis
    const algorithmScore = this.asNumber(merged.algorithmScore, (apv * 0.6) + (rewatchRatio * 0.4));
    const socialProofMultiplier = this.asNumber(merged.socialProofMultiplier, 1.0);
    
    // Viral Potential: S-Tier Weighted Formula
    const velocityScore = Math.min(1, firstHourVelocity / 1000);
    const viralPotential = this.round((algorithmScore * 0.4) + (velocityScore * 0.3) + (shortsFeedShare * 0.2) + (socialProofMultiplier * 0.1));

    const extremeTriggered =
      apv > ClosedLoopEvolutionService.thresholds.apvExtreme
      || vphBaselineRatio > ClosedLoopEvolutionService.thresholds.vphExtremeBaselineRatio
      || shortsFeedShare > ClosedLoopEvolutionService.thresholds.shortsFeedExtreme
      || rewatchRatio > ClosedLoopEvolutionService.thresholds.rewatchExtreme
      || !!merged.hasExtremeApv;

    const signalLevel: SignalLevel =
      extremeTriggered || viralPotential >= 0.82
        ? 'EXTREME'
        : viralPotential >= 0.62 || apv >= 0.6 || vphBaselineRatio >= 1.5
          ? 'HIGH'
          : viralPotential >= 0.42
            ? 'NORMAL'
            : 'LOW';

    const recommendedCadenceMinutes = signalLevel === 'EXTREME'
      ? ClosedLoopEvolutionService.thresholds.burstCadenceMinutes
      : signalLevel === 'HIGH'
        ? ClosedLoopEvolutionService.thresholds.highCadenceMinutes
        : ClosedLoopEvolutionService.thresholds.normalCadenceMinutes;
    const burstMode = signalLevel === 'EXTREME';

    const lifecycleStage = String(merged.lifecycleStage || 'UNKNOWN').toUpperCase();

    return {
      signalLevel,
      burstMode,
      apv: this.round(apv),
      rewatchRatio: this.round(rewatchRatio),
      firstHourVelocity: this.round(firstHourVelocity),
      vphBaselineRatio: this.round(vphBaselineRatio),
      shortsFeedShare: this.round(shortsFeedShare),
      viralPotential,
      recommendedCadenceMinutes,
      burstUntil: burstMode
        ? new Date(Date.now() + ClosedLoopEvolutionService.thresholds.burstDurationHours * 60 * 60 * 1000).toISOString()
        : null,
      burstExitVphBaselineRatio: ClosedLoopEvolutionService.thresholds.burstExitVphBaselineRatio,
      lifecycleStage: lifecycleStage === 'VIRAL' ? 'VIRAL' : 'SEEDING',
      goldenHoursUTC: typeof merged.goldenHoursUTC === 'string' ? merged.goldenHoursUTC : null,
      reachEfficiency: this.asNumber(merged.reachEfficiency ?? merged.algorithmScore, null),
      reason: `signal=${signalLevel}; stage=${lifecycleStage}; potential=${viralPotential}; apv=${this.round(apv)}; velocity=${this.round(firstHourVelocity)}; shortsFeed=${this.round(shortsFeedShare)}`
    };
  }

  public parseAndConstrainPlan(rawPlan: string, context: { preferredPlatform: string; signal: DecisionSignal }): EvolutionTask {
    const parsed = this.parseLooseJson(rawPlan);
    const source = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!source || typeof source !== 'object') {
      throw new Error('AI plan did not contain a JSON object.');
    }

    const title = this.enforceTitleStyle(this.safeString(source.title || 'Wait for it... the AI snaps back 😱'));
    const tags = this.normalizeTags(source.tags);
    const description = this.buildShortsDescription(
      this.safeString(source.description || `Signal ${context.signal.signalLevel}: ${context.signal.reason}`),
      tags
    );
    const pinnedComment = this.safeString(source.pinnedComment || '⚠️ Anomaly detected at 0:04. What would you do? 👇');
    const videoPrompt = this.enforceVideoPromptSafety(this.safeString(source.videoPrompt || description));
    const viralProtocol = ViralProtocolValidator.normalizeSpec(source.viralProtocol || source.protocolSpec);
    const schedule = source.scheduledDate && source.scheduledTime
      ? null
      : DailyPublishScheduler.nextSlot(this.db, 'KAREN_AI', context.signal);

    return {
      title,
      description,
      pinnedComment,
      preferredPlatform: this.safeString(source.preferredPlatform || context.preferredPlatform || 'geminigen').toLowerCase(),
      videoPrompt,
      tags,
      playlists: this.normalizePlaylists(source.playlists),
      alteredContent: 'YES',
      scheduledDate: this.validDate(source.scheduledDate) ? source.scheduledDate : schedule?.scheduledDate || null,
      scheduledTime: this.safeString(source.scheduledTime || '') || schedule?.scheduledTime || null,
      viralProtocol
    };
  }

  private async collectSenseLayer(runId: string, channelId: string, options: RunClosedLoopOptions): Promise<NormalizedSenseSnapshot[]> {
    const queue = this.getSenseQueue();
    const snapshots: NormalizedSenseSnapshot[] = [];
    const agent = options.collectSense === false ? null : new AskStudioAgent();
    let senseProviderUnavailable = false;

    try {
      for (const metric of queue) {
        let rawResponse = options.senseResponses?.[metric.key];
        if (!rawResponse) {
          if (agent && !senseProviderUnavailable) {
            const result = await this.resolveSenseResponse(agent, metric);
            rawResponse = result.rawResponse;
            senseProviderUnavailable = result.providerFailed;
          } else {
            rawResponse = this.buildSenseFallback(metric, senseProviderUnavailable ? 'sense provider unavailable' : 'sense collection disabled');
          }
        }
        if (AIProviderFactory.isControlledFallbackResponse(rawResponse) && !this.allowProviderFallbackResponse()) {
          throw new Error(`Sense metric ${metric.key} returned a controlled Ask Studio fallback response.`);
        }
        const snapshot = this.normalizeAskStudioResponse(metric.key, rawResponse);
        snapshots.push(snapshot);
        this.insertSenseSnapshot(runId, channelId, metric, snapshot);
      }
      return snapshots;
    } finally {
      await agent?.cleanup().catch(() => undefined);
    }
  }

  private async generatePlan(
    signal: DecisionSignal,
    snapshots: NormalizedSenseSnapshot[],
    preferredPlatform: string,
    feedback: EvolutionFeedbackContext,
    sequence?: Array<'Arena' | 'Gemini' | 'AskStudio'>
  ): Promise<string> {
    // [V10.1 Optimization] Sovereign Single-Brain Architecture
    // If Ask Studio already provided a superPlan, use it directly.
    const superSnapshot = snapshots.find(s => s.metricKey === 'superPlan');
    if (superSnapshot && !superSnapshot.cleanText.includes('provider failed')) {
      SysLogService.info('[ClosedLoopEvolution] Using Sovereign Super Plan directly from Ask Studio.');
      return superSnapshot.cleanText;
    }

    const prompt = this.buildPlanPrompt(signal, snapshots, preferredPlatform, feedback);
    try {
      const response = await this.withTimeout(
        AIProviderFactory.executeWithFailover(prompt, sequence),
        ClosedLoopEvolutionService.planPromptTimeoutMs,
        'Plan generation provider timeout'
      );
      if (AIProviderFactory.isControlledFallbackResponse(response) && !this.allowProviderFallbackResponse()) {
        throw new Error('Plan generation provider returned a controlled fallback response.');
      }
      return response;
    } catch (error: any) {
      if (!this.allowProviderFallbackResponse()) throw error;
      SysLogService.warn('[ClosedLoopEvolution] Provider plan generation failed; using deterministic local plan.', { error: error.message });
      await AIProviderFactory.cleanupAll().catch(() => undefined);
      return JSON.stringify(this.buildDeterministicPlan(signal, preferredPlatform, feedback));
    }
  }

  private async performPingPongVerification(runId: string, channelId: string, snapshots: NormalizedSenseSnapshot[], task: EvolutionTask): Promise<void> {
    SysLogService.info(`[ClosedLoopEvolution][${channelId}] Initiating Ping-Pong verification for run ${runId}...`);
    
    const superPlan = snapshots.find(s => s.metricKey === 'superPlan');
    if (!superPlan || superPlan.status !== 'COLLECTED') {
      SysLogService.warn(`[ClosedLoopEvolution][${channelId}] Ping-Pong skipped: superPlan not collected.`);
      return;
    }

    // Ping: Low-level DOM check for First Hour Velocity
    const trafficMetric = snapshots.find(s => s.metricKey === 'trafficAudience');
    const domesticVelocity = this.asNumber(trafficMetric?.values.firstHourVelocity, 0);
    const sovereignVelocity = this.asNumber(superPlan.values.firstHourVelocity ?? superPlan.values.velocity, 0);

    // Pong: Compare and reconcile
    if (sovereignVelocity > 0 && domesticVelocity > 0) {
      const variance = Math.abs(sovereignVelocity - domesticVelocity) / Math.max(sovereignVelocity, domesticVelocity);
      if (variance > 0.5) {
        SysLogService.warn(`[ClosedLoopEvolution][${channelId}] Ping-Pong Anomaly: Velocity variance ${Math.round(variance * 100)}% (Sovereign: ${sovereignVelocity}, Domestic: ${domesticVelocity})`);
        // If variance is extreme, we could mutate the task here, but for now we just log it as a risk signal.
      } else {
        SysLogService.info(`[ClosedLoopEvolution][${channelId}] Ping-Pong Verified: Velocity alignment within ${Math.round(variance * 100)}%.`);
      }
    }
  }

  private async resolveSenseResponse(agent: AskStudioAgent, metric: SenseMetricSpec): Promise<{ rawResponse: string; providerFailed: boolean }> {
    try {
      const rawResponse = await this.withTimeout(
        agent.executePrompt(metric.askStudioPrompt),
        ClosedLoopEvolutionService.sensePromptTimeoutMs,
        `Sense metric ${metric.key} provider timeout`
      );
      return { rawResponse, providerFailed: false };
    } catch (error: any) {
      if (!this.allowProviderFallbackResponse()) throw error;
      SysLogService.warn(`[ClosedLoopEvolution] Sense metric ${metric.key} failed; using placeholder signal.`, { error: error.message });
      await agent.cleanup().catch(() => undefined);
      return { rawResponse: this.buildSenseFallback(metric, error.message), providerFailed: true };
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timer: NodeJS.Timeout | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private allowProviderFallbackResponse(): boolean {
    return process.env.ALLOW_AI_PROVIDER_FALLBACK_RESPONSE === 'true';
  }

  private buildSenseFallback(metric: SenseMetricSpec, reason: string): string {
    if (metric.key === 'superPlan') {
      return JSON.stringify({ error: `Sovereign plan generation failed: ${reason}` });
    }
    const payloadByMetric: Record<string, Record<string, number | string | boolean>> = {
      channelOverview: { views: 0, subscribersDelta: 0, avdSeconds: 0, lifecycleStage: 'SEEDING' },
      videoPerformance: { algorithmScore: 0.5, viralSignals: [], hasExtremeApv: false, apv: 0.5 },
      trafficAudience: { goldenHoursUTC: '00:00', shortsFeedShare: 0.5, firstHourVelocity: 0 },
      engagementComments: { socialProofMultiplier: 1.0, likeRate: 0.05, audienceDemand: 'none', sentiment: 'NEUTRAL' }
    };
    return JSON.stringify(payloadByMetric[metric.key] || { error: reason });
  }

  private buildDeterministicPlan(
    signal: DecisionSignal,
    preferredPlatform: string,
    feedback: EvolutionFeedbackContext
  ): Record<string, unknown> {
    const selectedKeywords = feedback.selectedGene?.keywords?.slice(0, 3).join(', ') || 'AI, checkout, karma';
    return {
      title: 'Wait! The AI checkout caught it instantly',
      description: `Signal ${signal.signalLevel}: ${signal.reason}. Focus keywords: ${selectedKeywords}.`,
      pinnedComment: 'Wait! Did the ending loop catch you?',
      preferredPlatform,
      videoPrompt: [
        'CCTV footage, photorealistic grainy low-fi vertical recording.',
        'A generic adult shopper rudely taps an unbranded self-checkout machine at 0.0s.',
        'At 1.2s the screen flashes red with a harmless warning beep.',
        'Between 4.5s and 7.5s, the machine sprays harmless foam onto the shopper jacket as slapstick instant karma.',
        'No logos, no brands, no injuries, no copyrighted characters.',
        'The final frame matches the opening frame for a seamless loop.'
      ].join(' '),
      viralProtocol: {
        hookWindowSeconds: 0.8,
        patternInterruptSecond: 1.2,
        maxShotDurationSeconds: 2.5,
        payoffStartSecond: 4.5,
        payoffEndSecond: 7.5,
        totalDurationSeconds: 8.9,
        loopClosure: true,
        requiredAesthetic: 'CCTV footage',
        conflictType: 'Human vs Smart Device'
      },
      tags: ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'],
      playlists: ['Karen vs AI Shorts', 'Instant Karma Fails'],
      alteredContent: 'YES',
      scheduledDate: null,
      scheduledTime: null
    };
  }

  private buildPlanPrompt(
    signal: DecisionSignal,
    snapshots: NormalizedSenseSnapshot[],
    preferredPlatform: string,
    feedback: EvolutionFeedbackContext
  ): string {
    return `
Return JSON only. Build one YouTube Shorts task using this 7-Point Protocol:
1. Hook must occur by 0.8s and never later than 1.0s.
2. Pattern interrupt must occur between 1.0s and 1.5s, target 1.2s.
3. No shot can last over 2.5s.
4. Payoff must start between 4.5s and 7.5s.
5. Final frame must physically match the opening frame for a seamless loop.
6. Use only CCTV footage, Dashcam, Smartphone vertical recording, Security camera, or Digital Forensics aesthetics.
7. Use only Human vs Smart Device, Human vs Infrastructure, or Human vs AI Robot conflict.

Safety firewall:
- Generic adult subjects only.
- No minors, public figures, celebrities, protected-group references, politics, police, protests, brands, weapons, blood, severe crime, fatal harm, or copyrighted IP.
- No cinematic, studio lighting, film look, or brand-specific visual style.
- Title must be under 80 characters.

Decision signal:
${JSON.stringify(signal)}

Sense snapshots:
${JSON.stringify(snapshots.map(s => ({ metricKey: s.metricKey, values: s.values, cleanText: s.cleanText.slice(0, 500) })))}

Evolution feedback:
${JSON.stringify({
  niche: feedback.niche,
  selectedGene: feedback.selectedGene
    ? {
        id: feedback.selectedGene.id,
        sourceChannel: feedback.selectedGene.sourceChannel,
        apv: feedback.selectedGene.apv,
        keywords: feedback.selectedGene.keywords,
        selectionScore: feedback.selectedGene.selectionScore,
        retentionScore: feedback.selectedGene.retentionScore,
        fitnessStatus: feedback.selectedGene.fitnessStatus,
        promptStructure: feedback.selectedGene.promptStructure
      }
    : null,
  failureTags: feedback.failureTags,
  failureSummary: feedback.failureSummary,
  retentionGenome: feedback.retentionGenome,
  retentionDirective: feedback.retentionDirective,
  rankedGenes: feedback.rankedGenes
})}

Preferred generation platform: ${preferredPlatform}

Required JSON shape:
{
  "title": "string under 80 chars",
  "description": "string",
  "pinnedComment": "string",
  "preferredPlatform": "${preferredPlatform}",
  "videoPrompt": "string",
  "viralProtocol": {
    "hookWindowSeconds": 0.8,
    "patternInterruptSecond": 1.2,
    "maxShotDurationSeconds": 2.5,
    "payoffStartSecond": 4.5,
    "payoffEndSecond": 7.5,
    "totalDurationSeconds": 8.9,
    "loopClosure": true,
    "requiredAesthetic": "CCTV footage",
    "conflictType": "Human vs Smart Device"
  },
  "tags": ["string"],
  "playlists": ["Karen vs AI Shorts", "Instant Karma Fails"],
  "alteredContent": "YES",
  "scheduledDate": "America/New_York YYYY-MM-DD or null",
  "scheduledTime": "America/New_York HH:MM or null"
}
`;
  }

  private buildFeedbackContext(
    channelId: string,
    snapshots: NormalizedSenseSnapshot[],
    signal: DecisionSignal
  ): EvolutionFeedbackContext {
    const channel = this.db.prepare('SELECT niche FROM channels WHERE id = ?').get(channelId) as { niche?: string } | undefined;
    const niche = channel?.niche || 'Cyberpunk Tech Reviews';
    const snapshotKeywords = this.extractFeedbackKeywords(niche, snapshots);
    const fitnessMap = this.genomeFitness.getFitnessMap();
    const rankedGenes = this.genomeSelector.rankGenes(this.viralGenetic.getGenes(), snapshotKeywords, fitnessMap);
    const selectedGene = rankedGenes[0] || null;
    const failureSummary = this.genomeFitness.getRecentFailureSummary();
    const trendReport = {
      keywords: [...new Set([...snapshotKeywords, ...(selectedGene?.keywords || [])])].slice(0, 10),
      topTopics: snapshotKeywords.slice(0, 5),
      timestamp: new Date().toISOString()
    };
    const baseGenome = this.retentionGenome.createGenome(niche, trendReport, selectedGene?.keywords || []);
    const mutatedGenome = this.retentionGenome.applyFailureMutation(baseGenome, failureSummary.topReasons);
    const retentionGenome = this.retentionGenome.evolveGenome(
      mutatedGenome,
      Math.min(1, signal.viralPotential),
      Math.min(1, (signal.apv + signal.rewatchRatio) / 2)
    );
    const strictGenome = this.applyStrictViralTiming(retentionGenome);

    return {
      niche,
      selectedGene,
      failureTags: failureSummary.topReasons,
      failureSummary: failureSummary.summary,
      retentionGenome: strictGenome,
      retentionDirective: this.retentionGenome.compileDirective(strictGenome),
      rankedGenes: rankedGenes.slice(0, 5).map(gene => ({
        id: gene.id,
        sourceChannel: gene.sourceChannel,
        apv: gene.apv,
        keywords: gene.keywords,
        selectionScore: gene.selectionScore,
        retentionScore: gene.retentionScore,
        fitnessStatus: gene.fitnessStatus
      }))
    };
  }

  private applyStrictViralTiming(genome: RetentionGenome): RetentionGenome {
    return {
      ...genome,
      hookWindowSeconds: 0.8,
      averageShotDurationSeconds: Math.min(genome.averageShotDurationSeconds, 2.0),
      cutFrequency: 'surge',
      introFps: 60,
      peakFps: 60,
      patternInterruptSecond: 1.2,
      payoffSecond: 6.0,
      captionDensity: 'high'
    };
  }

  private applyFeedbackToTask(task: EvolutionTask, feedback: EvolutionFeedbackContext): EvolutionTask {
    const genePrompt = feedback.selectedGene?.promptStructure
      ? `[SOURCE_GENE ${feedback.selectedGene.id}] ${feedback.selectedGene.promptStructure}`
      : '';
    const failureGuard = feedback.failureTags.length > 0
      ? `[FAILURE_IMMUNITY] Avoid prior failure tags: ${feedback.failureTags.join(', ')}. ${feedback.failureSummary}`
      : `[FAILURE_IMMUNITY] ${feedback.failureSummary}`;
    const videoPrompt = [
      task.videoPrompt,
      genePrompt,
      feedback.retentionDirective,
      failureGuard
    ].filter(Boolean).join(' ');
    const validated = ViralProtocolValidator.enforce({
      videoPrompt,
      viralProtocol: task.viralProtocol
    });

    if (!validated.passed) {
      throw new Error(`7-Point Viral Protocol failed: ${validated.errors.join(', ')}`);
    }

    return {
      ...task,
      viralProtocol: validated.spec,
      videoPrompt: this.enforceVideoPromptSafety(validated.repairedPrompt || videoPrompt),
      tags: [...new Set([...task.tags, ...feedback.retentionGenome.keywordCluster])].slice(0, 12)
    };
  }

  private extractFeedbackKeywords(niche: string, snapshots: NormalizedSenseSnapshot[]): string[] {
    const words = [
      niche,
      ...snapshots.flatMap(snapshot => [
        snapshot.cleanText,
        ...Object.values(snapshot.values).map(value => String(value))
      ])
    ].join(' ');

    return [...new Set(
      words
        .split(/[^a-zA-Z0-9]+/)
        .map(word => word.trim())
        .filter(word => word.length >= 3 && !/^(the|and|for|with|json|only|true|false|null)$/i.test(word))
    )].slice(0, 12);
  }

  private insertManifest(channelId: string, task: EvolutionTask, signal: DecisionSignal, feedback: EvolutionFeedbackContext): string {
    const manifestId = `EVOLVE_PLAN_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const experimentId = `EXP_${channelId}_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
    const experimentArm = feedback.selectedGene?.id || `${task.preferredPlatform}_${signal.signalLevel}`.toUpperCase();
    const scheduledAtUtc = this.toUtcIso(task.scheduledDate, task.scheduledTime);
    const metadataValidation = ShortsMetadataContractService.validate({
      title: task.title,
      description: task.description,
      tags: task.tags,
      playlists: task.playlists,
      alteredContent: task.alteredContent,
      scheduledDate: task.scheduledDate,
      scheduledTime: task.scheduledTime,
      scheduledAtUtc
    });

    const proof = SovereignProofService.generateProof({
      id: manifestId,
      channelId,
      title: task.title,
      scheduledAtUtc
    });

    this.db.prepare(`
      INSERT INTO manifests (
        id, channelId, title, description, pinnedComment, status,
        scheduledDate, scheduledTime, scheduledAtUtc,
        commentStatus, ownerCommentStatus, pinnedCommentStatus, ghostCommentStatus,
        preferredPlatform, youtubeStatus, workflowOwner, uploadProgress,
        timestamp, videoPrompt, processingStatus, learningStatus, sourceGeneId, genomeSignature,
        growthComplianceStatus, growthComplianceNotes, experimentId, experimentArm,
        tags, playlists, alteredContent,
        metadataContractStatus, metadataRepairJson, metadataRepairedAt,
        lastError, lastUploadError, lastCommentError, updatedAt,
        provenance, authTimestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)
    `).run(
      manifestId,
      channelId,
      task.title,
      task.description,
      task.pinnedComment,
      'PLANNED',
      task.scheduledDate,
      task.scheduledTime,
      scheduledAtUtc,
      'PENDING',
      'PENDING',
      'PENDING',
      'NOT_REQUESTED',
      task.preferredPlatform,
      'PLANNED',
      'RALPH',
      0,
      Date.now(),
      task.videoPrompt,
      'PLANNED',
      'PENDING',
      feedback.selectedGene?.id || null,
      JSON.stringify(feedback.retentionGenome),
      'OWNER_ONLY',
      'Compliant growth only: owner-authenticated comment and pin; no artificial engagement.',
      experimentId,
      experimentArm,
      JSON.stringify(task.tags),
      JSON.stringify(task.playlists),
      task.alteredContent,
      metadataValidation.passed ? 'PASSED' : 'FAILED',
      JSON.stringify({ validation: metadataValidation }),
      null,
      Date.now(),
      proof.provenance,
      proof.authTimestamp
    );
    return manifestId;
  }

  private insertSenseSnapshot(runId: string, channelId: string, metric: SenseMetricSpec, snapshot: NormalizedSenseSnapshot): void {
    this.db.prepare(`
      INSERT INTO sense_snapshots (
        id, runId, channelId, metricKey, prompt, rawResponse,
        normalizedJson, numericValue, status, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `SENSE_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      runId,
      channelId,
      metric.key,
      metric.askStudioPrompt,
      snapshot.rawResponse,
      JSON.stringify(snapshot.values),
      snapshot.numericValue,
      snapshot.status,
      Date.now()
    );
  }

  private updateRun(runId: string, values: Record<string, string | number | null>): void {
    const entries = Object.entries({ ...values, updatedAt: Date.now() });
    const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
    this.db.prepare(`UPDATE evolution_runs SET ${assignments} WHERE id = ?`)
      .run(...entries.map(([, value]) => value), runId);
  }

  private cleanAskStudioText(value: string): string {
    return String(value || '')
      .replace(/Ask Studio/gi, ' ')
      .replace(/How can Ask Studio help me\?/gi, ' ')
      .replace(/AI can make mistakes\.[\s\S]*$/gi, ' ')
      .replace(/Summarize comments|Suggest new video ideas|Summarize my channel performance/gi, ' ')
      .replace(/```(?:json)?|```/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractValues(text: string): Record<string, number | string | boolean> {
    const values: Record<string, number | string | boolean> = {};
    const json = this.tryParseLooseJson(text);
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      for (const [key, value] of Object.entries(json)) {
        values[key] = typeof value === 'number' ? value : typeof value === 'boolean' ? value : String(value);
      }
      return values;
    }

    const patterns: Array<[string, RegExp]> = [
      ['algorithmScore', /(?:algorithm\s*score|score)[^0-9]*(\d+(?:\.\d+)?)/i],
      ['firstHourVelocity', /first\s*hour\s*(?:velocity|views)?[^0-9]*(\d+(?:\.\d+)?)/i],
      ['averageViewPercentage', /(?:average\s*view|apv|viewed)[^0-9]*(\d+(?:\.\d+)?)\s*%/i],
      ['rewatchRatio', /(?:rewatch|replay|loop)[^0-9]*(\d+(?:\.\d+)?)/i],
      ['vphBaselineRatio', /(?:vph|velocity)[^0-9]*(\d+(?:\.\d+)?)\s*(?:x|times)/i],
      ['shortsFeedShare', /(?:shorts\s*feed|feed\s*share)[^0-9]*(\d+(?:\.\d+)?)\s*%/i],
      ['socialProofMultiplier', /social\s*proof[^0-9]*(\d+(?:\.\d+)?)/i],
      ['likeRate', /like\s*rate[^0-9]*(\d+(?:\.\d+)?)\s*%/i],
      ['completionRate', /completion[^0-9]*(\d+(?:\.\d+)?)\s*%/i],
      ['first3sHold', /(?:first\s*3s|3\s*second|hook)[^0-9]*(\d+(?:\.\d+)?)\s*%/i],
      ['views', /views?[^0-9]*(\d+(?:\.\d+)?)/i],
      ['comments', /comments?[^0-9]*(\d+(?:\.\d+)?)/i]
    ];

    for (const [key, pattern] of patterns) {
      const match = text.match(pattern);
      if (match?.[1]) values[key] = Number(match[1]);
    }
    return values;
  }

  private pickPrimaryValue(metricKey: SenseMetricKey, values: Record<string, number | string | boolean>): number | null {
    const candidates: Record<SenseMetricKey, string[]> = {
      channelOverview: ['views', 'subscribersDelta', 'avdSeconds'],
      videoPerformance: ['algorithmScore', 'apv'],
      trafficAudience: ['shortsFeedShare', 'firstHourVelocity'],
      engagementComments: ['socialProofMultiplier', 'likeRate'],
      yppSprint: ['yppSprintScore', 'monetizationReadiness'],
      superPlan: []
    };

    if (!candidates[metricKey]) return null;
    for (const key of candidates[metricKey]) {
      const value = values[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
    return null;
  }

  private parseLooseJson(raw: string): any {
    const parsed = this.tryParseLooseJson(raw);
    if (parsed) return parsed;
    throw new Error('Unable to parse AI plan JSON.');
  }

  private tryParseLooseJson(raw: string): any | null {
    const cleaned = String(raw || '').replace(/```(?:json)?|```/gi, '').trim();
    const candidate = this.extractJsonCandidate(cleaned);
    if (!candidate) return null;
    for (const text of [candidate, this.fixCommonJson(candidate)]) {
      try {
        return JSON.parse(text);
      } catch {
        // try next repair
      }
    }
    return null;
  }

  private extractJsonCandidate(text: string): string | null {
    const firstObject = text.indexOf('{');
    const firstArray = text.indexOf('[');
    const start = firstArray >= 0 && (firstArray < firstObject || firstObject < 0) ? firstArray : firstObject;
    if (start < 0) return null;
    const open = text[start];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    for (let i = start; i < text.length; i += 1) {
      if (text[i] === open) depth += 1;
      if (text[i] === close) depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
    return text.slice(start);
  }

  private fixCommonJson(value: string): string {
    return value
      .replace(/,(\s*[}\]])/g, '$1')
      .replace(/(\{|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
      .replace(/'/g, '"');
  }

  private truncateTitle(value: string): string {
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized.length < 80 ? normalized : normalized.slice(0, 79).trim();
  }

  private enforceTitleStyle(value: string): string {
    const suspense = /wait|shocking|caught|instant|karma|ai|fail/i.test(value) ? value : `Wait for it... ${value}`;
    const emojiCount = (suspense.match(/[\u{1F300}-\u{1FAFF}]/gu) || []).length;
    const withEmoji = emojiCount > 0 ? suspense : `${suspense} 😱`;
    return this.truncateTitle(withEmoji);
  }

  private buildShortsDescription(hook: string, tags: string[]): string {
    const hashtags = tags.slice(0, 3).map(tag => `#${tag.replace(/[^a-zA-Z0-9]+/g, '')}`).join(' ');
    return [
      hook,
      'Subscribe or you\'re next 🤖🎯',
      hashtags,
      'AI-generated satire comedy. Altered/synthetic content.'
    ].filter(Boolean).join('\n\n');
  }

  private enforceVideoPromptSafety(value: string): string {
    const safe = value
      .replace(/\b(Mickey|Spider-?Man|Batman|Superman|Taylor Swift|Elon Musk|Trump|Biden)\b/gi, 'a generic public archetype')
      .trim();
    return `${safe} Use original generic characters only. Vertical 9:16. Clearly synthetic altered-content style.`;
  }

  private normalizeTags(value: any): string[] {
    const dynamic = this.normalizeList(value)
      .map(tag => tag.replace(/^#/, '').trim())
      .filter(Boolean)
      .filter(tag => !ClosedLoopEvolutionService.baseTags.some(base => base.toLowerCase() === tag.toLowerCase()))
      .slice(0, 3);
    return [...ClosedLoopEvolutionService.baseTags, ...dynamic].slice(0, 12);
  }

  private normalizePlaylists(value: any): string[] {
    const requested = this.normalizeList(value);
    return [...new Set([...ClosedLoopEvolutionService.defaultPlaylists, ...requested])].slice(0, 3);
  }

  private normalizeList(value: any): string[] {
    if (Array.isArray(value)) return value.map(item => this.safeString(item)).filter(Boolean);
    if (typeof value === 'string') return value.split(',').map(item => this.safeString(item)).filter(Boolean);
    return [];
  }

  private safeString(value: any): string {
    return String(value ?? '').replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
  }

  private validDate(value: any): boolean {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  private toUtcIso(date?: string | null, time?: string | null): string | null {
    if (!date || !time) return null;
    return DailyPublishScheduler.fromLocal(date, time)?.scheduledAtUtc || null;
  }

  private asNumber(value: unknown, fallback: number): number {
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  }

  private round(value: number): number {
    return Math.round(value * 1000) / 1000;
  }

  private normalizeRatio(value: number): number {
    return value > 1 ? value / 100 : value;
  }
}
