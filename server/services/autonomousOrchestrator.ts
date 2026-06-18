import { FleetManager, ChannelConfig } from './fleetManager';
import { DopamineService } from './dopamineService';
import { MatrixUploader } from '../matrix/MatrixUploader';
import { AssetIntelligence } from './assetIntelligence';
import { StrategyRouter } from './strategyRouter';
import { SysLogService } from './sysLogService';
import { SovereignWalletService } from './sovereignWalletService';
import { SURVIVAL_CONFIG } from '../survival/config';
import { SensoryObserver } from './sensoryObserver';
import { ViralGeneticService } from './viralGeneticService'; // [NEW] Phase 5
import { DCCPCompiler } from './DCCPCompiler';
import { GoogleFlowService } from './GoogleFlowService';
import { GeminigenVeoService } from './GeminigenVeoService';
import { SeeDanceService } from './SeeDanceService';
import { ViralEvolutionService } from './viralEvolutionService';
import { TrendContextService } from './TrendContextService';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';
import { AEVEngine } from '../../src/services/AEVEngine';
import { RetentionGenomeService } from './RetentionGenomeService';
import { RetentionTelemetryService } from './RetentionTelemetryService';
import { GenomeSelectorService } from './GenomeSelectorService';
import { GenomeFitnessService } from './GenomeFitnessService';
import fs from 'fs';
import path from 'path';

export class AutonomousOrchestrator {
  private readonly providerCooldownMs = 30 * 60 * 1000;
  private readonly channelFailureLimit = 3;
  private readonly channelFailureCooldownMs = 20 * 60 * 1000;
  private memoryPath = path.join(process.cwd(), '.claude', 'memory', 'progress.txt');
  private fleetManager = new FleetManager();
  private dopamineService = new DopamineService();
  private assetIntelligence = new AssetIntelligence();
  private walletService = new SovereignWalletService();
  private sensory = new SensoryObserver();
  private viralGenetic = new ViralGeneticService(); // [NEW] Phase 5
  private viralEvolution = new ViralEvolutionService();
  private trendContext = new TrendContextService();
  private retentionGenome = new RetentionGenomeService();
  private retentionTelemetry = new RetentionTelemetryService();
  private genomeSelector = new GenomeSelectorService();
  private genomeFitness = new GenomeFitnessService();

  // V9.0 Triple-Engine AI Video Generation
  private googleFlow = new GoogleFlowService();
  private geminigen = new GeminigenVeoService();
  private seeDance = new SeeDanceService();

  private isRunning: boolean = false;
  private activeLoops: Set<string> = new Set();
  private providerCooldowns = new Map<string, { until: number; reason: string }>();
  private channelFailureState = new Map<string, { count: number; cooldownUntil: number; reason: string }>();

  public start(): void {
    if (this.isRunning) {
      SysLogService.warn('[AutonomousOrchestrator] Orchestrator is already running.');
      return;
    }

    this.isRunning = true;
    SysLogService.info('[AutonomousOrchestrator] 🚀 Autonomous Heartbeat Initiated. The Engine is ALIVE.');

    // [Phase 7] Praetorian Deterministic Recovery
    this.resumeWill();

    // Start the fleet monitor to dynamically spawn loops for active channels
    if (process.env.E2E_REAL_MODE === 'true') {
      SysLogService.info('[AutonomousOrchestrator] E2E strict real mode active: delaying fleet monitor startup by 10 minutes to secure memory resources.');
      setTimeout(() => {
        if (this.isRunning) {
          this.monitorFleet();
        }
      }, 600000);
    } else {
      this.monitorFleet();
    }

    // [Phase 9] Start the timeline watcher for scheduled publishing resonance
    this.monitorSchedules();
  }

  public stop(): void {
    this.isRunning = false;
    SysLogService.info('[AutonomousOrchestrator] 🛑 Autonomous Heartbeat Terminated.');
  }

  /**
   * [Phase 9] Watcher loop to detect when a Scheduled video reaches its publish time.
   * Fires the Ghost Swarm and syncs the PUBLISHED status to the React generic matrix.
   */
  private async monitorSchedules() {
    SysLogService.info(`[AutonomousOrchestrator] 🕒 Time-Watcher Loop started for SCHEDULED assets.`);
    while (this.isRunning) {
      try {
        const db = (await import('./databaseService')).DatabaseService.getInstance();

        // Find all SCHEDULED videos
        const scheduledVideos = db.prepare(`SELECT * FROM manifests WHERE status = 'SCHEDULED' AND scheduledDate IS NOT NULL`).all() as any[];
        const now = new Date();

        for (const video of scheduledVideos) {
          if (!video.scheduledTime || !video.videoPath) continue;

          const publishTimeString = `${video.scheduledDate}T${video.scheduledTime}:00`;
          const publishTime = new Date(publishTimeString);

          if (now >= publishTime) {
            SysLogService.info(`[Time-Watcher] ⏰ Scheduled publish threshold reached for ${video.id} (${video.title}).`);

            // 1. Update status to PUBLISHED
            SysLogService.info(`[Time-Watcher] Manifest ${video.id} is now owned by RalphLoop for publish-state finalization.`);

            // 2. Post-publish side effects are now handled in RalphLoop.
            SysLogService.info(`[Time-Watcher] Swarm dispatch skipped for ${video.id}; RalphLoop will coordinate post-publish actions.`);
          }
        }
      } catch (error: any) {
        SysLogService.error(`[Time-Watcher] Error monitoring schedules: ${error.message}`);
      }

      // Check every 60 seconds
      await this.sleep(60000);
    }
  }

  private async monitorFleet() {
    while (this.isRunning) {
      const channels = this.fleetManager.getChannels();

      for (const channel of channels) {
        if (channel.status === 'active' && !this.activeLoops.has(channel.id)) {
          this.activeLoops.add(channel.id);
          // Fire and forget the neural loop
          this.neuralLoop(channel.id).catch(err => {
            SysLogService.error(`[AutonomousOrchestrator] Fatal error in neural loop for ${channel.id}`, { error: err.message });
            this.activeLoops.delete(channel.id);
          });
        }
      }

      // Check every minute for new channels or status changes
      await this.sleep(60000);
    }
  }

  /**
   * 核心意志循环：Think -> Act -> Observe -> Repeat
   */
  private async neuralLoop(channelId: string) {
    SysLogService.info(`[NeuralLoop] Initiating ReAct sequence for ${channelId}`);

    while (this.isRunning) {
      try {
        // 1. Think: 检查生存状态
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'THINK' });
        const tier = await this.fleetManager.getSurvivalTier(channelId);
        if (tier === 'DEAD') {
          SysLogService.info(`[NeuralLoop] Channel ${channelId} is DEAD.Terminating loop.`);
          this.activeLoops.delete(channelId);
          break;
        }

        const channelCooldownRemaining = this.getChannelCooldownRemaining(channelId);
        if (channelCooldownRemaining > 0) {
          const state = this.channelFailureState.get(channelId)!;
          SysLogService.warn(`[NeuralLoop][${channelId}] Cooling down for ${Math.ceil(channelCooldownRemaining / 1000)}s after repeated failures: ${state.reason}`);
          this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
          await this.sleep(channelCooldownRemaining);
          continue;
        }

        // 0. [Sovereign] Check Gas for Action
        const hasGas = await this.walletService.checkGasForAction(channelId);
        if (!hasGas) {
          SysLogService.warn(`[NeuralLoop][${channelId}] Sequence aborted: Insufficient Base ETH for compute.`);
          this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
          await this.sleep(3600000); // 1 hour
          continue;
        }

        SysLogService.info(`[NeuralLoop][${channelId}] Survival Tier: ${tier} `);

        const channels = this.fleetManager.getChannels();
        const currentChannel = channels.find(c => c.id === channelId);
        const niche = currentChannel?.niche || 'Cyberpunk Tech Reviews';

        // [Phase 5] Check for dominant genes to inject
        const nicheTrendContext = await this.trendContext.getContext(niche);
        const candidateGenes = this.viralGenetic.getGenes();
        const fitnessMap = this.genomeFitness.getFitnessMap();
        const failureSummary = this.genomeFitness.getRecentFailureSummary();
        const bestGene = this.genomeSelector.pickBestGene(candidateGenes, nicheTrendContext.report.keywords, fitnessMap);
        const rawBaseGenome = this.retentionGenome.createGenome(niche, nicheTrendContext.report, bestGene?.keywords || []);
        const baseGenome = this.retentionGenome.applyFailureMutation(rawBaseGenome, failureSummary.topReasons);
        const evolvedStrategy = await this.viralEvolution.proposeEvolvedStrategy(
          channelId,
          niche,
          nicheTrendContext,
          baseGenome,
          failureSummary.summary
        );
        let prompt = `Niche: ${niche}`;
        if (bestGene && bestGene.sourceChannel !== channelId) {
          SysLogService.info(`[NeuralLoop][${channelId}] 🧬 Injecting dominant gene from ${bestGene.sourceChannel} (APV: ${bestGene.apv.toFixed(2)
            })`);
          SysLogService.info(
            `[NeuralLoop][${channelId}] Gene selector score=${bestGene.selectionScore.toFixed(2)} retention=${bestGene.retentionScore.toFixed(2)}`
          );
          prompt = `${prompt}. ${bestGene.promptStructure} `;
        }

        if (failureSummary.topReasons.length > 0) {
          SysLogService.info(
            `[NeuralLoop][${channelId}] Failure mutation applied to genome: ${failureSummary.topReasons.join(', ')}`
          );
        }

        prompt = `${prompt}. ${evolvedStrategy}. [TREND SIGNAL] ${nicheTrendContext.summary}. ${this.retentionGenome.compileDirective(baseGenome)} [FAILURE IMMUNITY] ${failureSummary.summary}`;

        const compiledPrompt = DCCPCompiler.compile(prompt);

        // [IPE Gate] 逻辑门禁：如果生成的指令不包含此物理指纹，严禁进入执行环节。
        if (!DCCPCompiler.validate(compiledPrompt)) {
          await this.pauseAfterFailure(channelId, 'DCCP validation failed', 10000);
          SysLogService.error(`[NeuralLoop][${channelId}][IPE_GATE] 逻辑坍缩：编译结果缺失物理指纹。严禁投射。`);
          continue;
        }

        let content: any = {};
        let title = '';
        let description = '';
        let pinnedComment = '';
        let pendingPlanId: string | null = null;
        let scheduledDate: string | undefined = undefined;
        let scheduledTime: string | undefined = undefined;

        try {
          // [Phase 9] Check for Scheduled Publish Plans from React UI
          const db = (await import('./databaseService')).DatabaseService.getInstance();
          const pendingPlan = db.prepare(`
            SELECT * FROM manifests
            WHERE channelId = ?
              AND status = 'GENERATING'
              AND (workflowOwner IS NULL OR workflowOwner = 'AUTO')
            ORDER BY timestamp ASC
            LIMIT 1
          `).get(channelId) as any;

          if (pendingPlan) {
            SysLogService.info(`[NeuralLoop][${channelId}] Found pending Publish Plan: ${pendingPlan.id} | ${pendingPlan.title} `);
            title = pendingPlan.title || `Lethal Asset ${Date.now()} `;
            description = pendingPlan.description || '';
            pinnedComment = pendingPlan.pinnedComment || '';
            pendingPlanId = pendingPlan.id;
            scheduledDate = pendingPlan.scheduledDate;
            scheduledTime = pendingPlan.scheduledTime;
            content = { title, description, pinnedComment };
          } else {
            SysLogService.info(`[NeuralLoop][${channelId}] No pending plans found. Generating auto-content...`);
            const lethalData = await this.dopamineService.generateLethalContent(compiledPrompt, tier);
            content = lethalData?.content || {};
            title = content.title || `Lethal Asset ${Date.now()} `;
            description = content.description || `Generated by AI Neural Engine V7.0`;
            pinnedComment = content.pinnedComment || `What do you think? Drop a comment below! 👇`;

            // [Phase 9.1] Use scheduler for auto-content to respect the 12-slot cadence
            const { DailyPublishScheduler } = await import('./DailyPublishScheduler');
            const slot = DailyPublishScheduler.nextSlot(db, channelId);
            scheduledDate = slot.scheduledDate;
            scheduledTime = slot.scheduledTime;
            SysLogService.info(`[NeuralLoop][${channelId}] Auto-content scheduled for ${scheduledDate} ${scheduledTime} (${slot.timezone})`);
          }
        } catch (error: any) {
          if (error.message?.includes('Quality Gate')) {
            SysLogService.warn(`[Meta - Agent] Quality Gate persistent failure detected.Triggering gene mutation...`);
            // this.triggerMetaAgentMutation();
            await this.pauseAfterFailure(channelId, error.message, 5000);
            continue; // Re-run the loop with mutated gene
          }
          throw error;
        }

        // 2. Render: 物理合成素材
        const contentTrendContext = await this.trendContext.getContext(niche, `${title} ${description} ${pinnedComment}`);
        const predictedPotential = await this.viralEvolution.predictViralPotential(title, description);
        const evolvedGenome = this.retentionGenome.evolveGenome(
          baseGenome,
          contentTrendContext.trendAlignment,
          predictedPotential.combined
        );
        const retentionCurve = this.retentionGenome.scoreCurve(
          evolvedGenome,
          title,
          description,
          contentTrendContext.trendAlignment
        );
        const aevResult = AEVEngine.calculate({
          views: 0,
          viewsTrend: 0,
          watchTime: 0,
          watchTimeTrend: 0,
          subscribers: 0,
          subscribersTrend: 0,
          retentionRate: 0.45 + (predictedPotential.retention * 0.35),
          avdPercent: 35 + (predictedPotential.combined * 45),
          interactionRate: 0.03 + (predictedPotential.ctr * 0.05),
          initialEngagement: predictedPotential.ctr >= 0.55,
          sessionDepth: 1 + predictedPotential.combined,
          fanActivation: predictedPotential.diversity * 0.2,
          trendAlignment: contentTrendContext.trendAlignment
        });

        content.retentionGenome = evolvedGenome;
        content.retentionSummary = retentionCurve.summary;
        content.videoPrompt = [
          content.videoPrompt,
          this.retentionGenome.compileDirective(evolvedGenome)
        ].filter(Boolean).join(' ');

        SysLogService.info(
          `[NeuralLoop][${channelId}] Trend-aligned AEV score ${aevResult.totalScore} | alignment=${contentTrendContext.trendAlignment.toFixed(2)} | predicted=${predictedPotential.combined.toFixed(2)} | retention=${retentionCurve.score.toFixed(2)}`
        );

        content.viralData = [
          content.viralData,
          `AEV score ${aevResult.totalScore}`,
          `Trend alignment ${contentTrendContext.trendAlignment.toFixed(2)}`,
          `Retention curve ${retentionCurve.score.toFixed(2)}`,
          retentionCurve.leadingSignals.join(', '),
          contentTrendContext.summary
        ].filter(Boolean).join(' | ');

        // [VIRAL QUALITY GATE] - 基因门禁：低质量演化严禁投射。
        const VIRAL_THRESHOLD = 750; // Configurable based on niche
        if (aevResult.totalScore < VIRAL_THRESHOLD) {
          await this.pauseAfterFailure(channelId, `AEV below threshold: ${aevResult.totalScore}`, 15000);
          SysLogService.warn(`[NeuralLoop][${channelId}][QUALITY_GATE] 演化退化：评分 ${aevResult.totalScore} 低于阈值 ${VIRAL_THRESHOLD}. 强制执行基因突变。`);
          // 记录反馈，引导下一次进化
          this.logProgress(`[${channelId}] REJECTED: Score ${aevResult.totalScore}. Reason: ${aevResult.bottlenecks.join(', ')}`);
          continue; // 重新进入循环，触发新的进化建议
        }

        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'RENDER' });
        SysLogService.info(`[NeuralLoop][${channelId}]RENDER: Initiating V8.0 Multi - Modal Synthesis Pipeline.`);

        // --- V9.0 Triple-Engine Video Generation Pipeline ---
        // 🥇 Google Flow (Veo 3.1) → 🥈 Geminigen (Veo 3.1/Sora 2) → 🥉 SeeDance 即梦 (ByteDance)
        const videoPrompt = VideoPromptSanitizer.sanitize(
          `${title}. ${description}. ${content.videoPrompt || ''} Cinematic, engaging, short - form vertical video.`,
          `autonomous-orchestrator:${channelId}`
        );
        let videoPath = '';

        const engines = [
          { name: 'Google Flow', fn: () => this.googleFlow.generateVideo(channelId, videoPrompt, { duration: '15s', aspectRatio: '9:16' }) },
          { name: 'Geminigen', fn: () => this.geminigen.generateVideo(channelId, videoPrompt, 'veo3.1') },
          { name: 'SeeDance 即梦', fn: () => this.seeDance.generateVideo(channelId, videoPrompt, 'ai-lab') },
        ];

        for (const engine of engines) {
          if (this.isProviderCoolingDown(engine.name)) {
            const cooldown = this.providerCooldowns.get(engine.name)!;
            SysLogService.warn(`[NeuralLoop][${channelId}] ${engine.name} cooling down until ${new Date(cooldown.until).toISOString()}: ${cooldown.reason}`);
            continue;
          }
          try {
            SysLogService.info(`[NeuralLoop][${channelId}]RENDER: Trying ${engine.name}...`);
            videoPath = await engine.fn();
            this.providerCooldowns.delete(engine.name);
            SysLogService.info(`[NeuralLoop][${channelId}] ✅ ${engine.name} succeeded!`);
            break;
          } catch (err: any) {
            if (this.shouldCooldownProvider(err?.message || '')) {
              this.providerCooldowns.set(engine.name, {
                until: Date.now() + this.providerCooldownMs,
                reason: err.message
              });
            }
            SysLogService.warn(`[NeuralLoop][${channelId}] ${engine.name} failed: ${err.message} `);
          }
        }

        if (!videoPath) {
          await this.pauseAfterFailure(channelId, 'All video engines failed', 30000);
          throw new Error('V9.0 Triple-Engine Pipeline: All engines failed to generate video.');
        }

        // Broadcast Media Ghosting (Visualizer)
        const mockBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        SysLogService.media(channelId, mockBase64, `[V8.0 Synth] ${title} `);

        // 3. Ignite: 突破物理门禁 (The Jitter Validation)
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'IGNITE' });
        SysLogService.info(`[NeuralLoop][${channelId}]IGNITE: Initiating pre - publish Sovereignty pulse.`);
        const uploader = new MatrixUploader(channelId);
        let videoUrl = '';
        try {
          const uploadResult = await uploader.uploadAndIgnite(
            videoPath,
            channelId,
            title,
            description,
            pinnedComment,
            scheduledDate,
            scheduledTime,
            undefined,
            {
              tags: ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'],
              playlists: ['Karen vs AI Shorts', 'Instant Karma Fails'],
              alteredContent: 'YES',
              strictMetadata: true
            }
          );
          videoUrl = uploadResult.youtubeUrl;

          if (pendingPlanId) {
            const newStatus = scheduledDate ? 'SCHEDULED' : 'PUBLISHED';
            const db = (await import('./databaseService')).DatabaseService.getInstance();
            db.prepare(`UPDATE manifests SET status = ?, videoPath = ? WHERE id = ? `).run(newStatus, videoUrl, pendingPlanId);
            SysLogService.info(`[NeuralLoop][${channelId}] Publish Plan ${pendingPlanId} marked as ${newStatus}.`);
          }


          this.fleetManager.updateChannelStatus(channelId, { lastUploadTime: Date.now() });
          this.broadcastPulse(`[${channelId}] Asset Deployed Successfully: ${videoUrl} `);

          // [Phase 8.5] Owner-only growth compliance boundary.
          SysLogService.info(`[GrowthCompliance] Secondary comment swarm skipped for ${channelId}; owner-authenticated comment only.`);

          // [Praetorian] Log deterministic progress
          this.logProgress(`[${channelId}]DEPLOYED: ${videoUrl} | Timestamp: ${new Date().toISOString()} `);
          this.channelFailureState.delete(channelId);
        } finally {
          await uploader.cleanup();
        }

        // 4. Sensory: 物理感知真实表现
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SENSORY' });
        SysLogService.info(`[Orchestrator] 点火完成。进入观察期...`);
        await this.sleep(10000); // Reduced wait for V8.5 rapid resonance
        const telemetry = await this.sensory.observe(videoUrl);
        const retentionSnapshot = this.retentionTelemetry.recordSnapshot(
          channelId,
          videoUrl,
          telemetry,
          content.retentionGenome || baseGenome,
          retentionCurve,
          contentTrendContext.trendAlignment
        );

        if (bestGene) {
          const fitnessRecord = this.genomeFitness.recordOutcome(bestGene, retentionSnapshot);
          SysLogService.info(
            `[NeuralLoop][${channelId}] Gene fitness updated: ${bestGene.id} -> ${fitnessRecord.status} | retention=${fitnessRecord.lastRetentionRate.toFixed(2)}`
          );
        }

        telemetry.retentionRate = retentionSnapshot.retentionRate;
        telemetry.avdPercent = retentionSnapshot.avdPercent;
        telemetry.first3sHold = retentionSnapshot.first3sHold;
        telemetry.completionRate = retentionSnapshot.completionRate;

        // [Phase 8.5] Viral Recursion Audit (Target: 10M)
        const isViral = await this.dopamineService.monitorViralLoop(channelId, telemetry.realApv);
        if (isViral) {
          SysLogService.info(`[APEX] ${channelId} has reached Viral Resonance.RANK: APEX_CONTENT.`);
        }

        // [Phase 5] Extract dominant genes if viral
        this.viralGenetic.extractAndInject(channelId, telemetry.realApv, content);

        // 4. Harvest: 收益入账与基因收割
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'HARVEST' });
        SysLogService.info(`[NeuralLoop][${channelId}]HARVEST: Recording yield and harvesting dominant genes.`);
        this.walletService.recordRevenue(channelId, '0.005');

        // 6. Repeat: 意志进化
        SysLogService.info(`[NeuralLoop][${channelId}]REPEAT: Updating memory and scheduling next cycle.`);
        const decision = StrategyRouter.decide(telemetry.realApv, telemetry.retentionRate);
        await this.fleetManager.updateSoul(channelId, telemetry, decision);

        // Self-Replication logic (Phase 7)
        const wallet = this.walletService.ensureWalletExists(channelId);
        if (parseFloat(wallet.balance) > 1.5) {
          // Spawn a child node
          const allChannels = this.fleetManager.getChannels();
          const currentChannel = allChannels.find(c => c.id === channelId);
          const childrenCount = allChannels.filter(c => c.parentId === channelId).length;
          const childId = `${channelId}_CHILD_${(childrenCount + 1).toString().padStart(2, '0')} `;

          SysLogService.info(`[NeuralLoop][${channelId}] 🧬 EVOLUTION: Sufficient funds.Spawning child node ${childId} `);

          allChannels.push({
            id: childId,
            name: `${childId} _Node`,
            niche: currentChannel?.niche || 'Cyberpunk Tech Reviews',
            uploadFrequencyHours: 24,
            status: 'active',
            parentId: channelId,
            birthTime: Date.now(),
            geneticSoul: currentChannel?.geneticSoul || prompt // [Deterministic Life] Inherit Genetic Soul
          });
          this.fleetManager.saveChannels(allChannels);

          // Deduct cost for spawning
          wallet.balance = (parseFloat(wallet.balance) - 1.0).toFixed(4);
          // Note: we'd need to save the wallet, but walletService.recordRevenue does it, let's just use a method or direct save
          this.walletService.recordRevenue(channelId, "-1.0");
        }

        // 根据生存等级决定休眠时间 (Heartbeat)
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
        await this.sleep(this.calculateCooldown(tier, telemetry.realApv));
      } catch (error: any) {
        SysLogService.error(`[NeuralLoop] 意志坍缩: ${channelId} `, { error: error.message });
        this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
        await this.sleep(60000); // 发生错误时强制进入 1 分钟冷静期
      }
    }
  }

  private calculateCooldown(tier: string, realApv: number = 0): number {
    // [Phase 9.2] Burst Mode Overclock: Fill the pipeline rapidly (every 2 mins)
    const isBurst = ['1', 'true', 'yes'].includes(String(process.env.YOUTUBE_BURST_MODE || '').toLowerCase());
    if (isBurst) {
      SysLogService.info(`[NeuralLoop] 🚀 Burst Mode Active: Overclocking heartbeat to 2-minute cadence.`);
      return 120_000; // 2 minutes
    }

    let baseCooldownHours = 24;
    if (tier === 'NORMAL') baseCooldownHours = 1;
    else if (tier === 'LOW_COMPUTE') baseCooldownHours = 4;
    else if (tier === 'CRITICAL') baseCooldownHours = 12;
    else if (tier === 'ARBITRAGE') baseCooldownHours = 2;

    let cooldownMs = baseCooldownHours * 60 * 60 * 1000;

    if (realApv > 1.5) {
      SysLogService.info(`[NeuralLoop] High Real APV detected! Reducing cooldown to exploit momentum.`);
      cooldownMs = Math.max(3600000, cooldownMs / 2); // Minimum 1 hour
    }

    return cooldownMs;
  }

  private broadcastPulse(message: string): void {
    SysLogService.info(`[WILL PULSE] ⚡ ${message} `);
  }


  /**
   * [Phase 7] Praetorian Deterministic Recovery logic.
   * Restores the operational stance from progress.txt on startup.
   */
  private resumeWill() {
    try {
      if (fs.existsSync(this.memoryPath)) {
        const memory = fs.readFileSync(this.memoryPath, 'utf-8');
        SysLogService.info('[AutonomousOrchestrator] [Praetorian] 意志重连中...', { recoveryData: memory });

        // Log the recovery event
        this.logProgress(`[SYSTEM] WILL RESUMED | Generation V7.0 | Timestamp: ${new Date().toISOString()} `);
      }
    } catch (e: any) {
      SysLogService.error('[AutonomousOrchestrator] [Praetorian] 意志重连失败', { error: e.message });
    }
  }

  /**
   * Logs tactical progress for deterministic session continuity.
   */
  private logProgress(message: string) {
    try {
      const timestamp = new Date().toISOString();
      const entry = `[HEARTBEAT] ${timestamp} | ${message} \n`;
      fs.appendFileSync(this.memoryPath, entry);
    } catch (e: any) {
      console.error(`[Praetorian] Progress logging failed: ${e.message} `);
    }
  }

  /**
   * [Meta-Agent] Gene Mutation Logic.
   * Directly modifies the IPE_GENE.md file to inject more lethal hooks
   * when the system faces persistent Quality Gate blockades.
   */
  private triggerMetaAgentMutation() {
    try {
      const genePath = path.join(process.cwd(), '.claude', 'skills', 'IPE_GENE.md');
      const mutationHeader = `#[MUTATED] Meta - Agent Generation ${Date.now()} \n`;
      const aggressiveGene = `[IPE_SIGNAL_GEN_001]\n正在捕获物理视界脉冲...警告！不可忽视的真相！\n🔥[CRITICAL_HOOK] 🔥 WAIT! YOU MUST SEE THIS!\n极致多巴胺捕获，物理视界全开控制。`;

      fs.writeFileSync(genePath, mutationHeader + aggressiveGene);
      SysLogService.info('[Meta-Agent] 🧬 指令基因已进化。IPE 指纹已重塑。');
    } catch (e: any) {
      SysLogService.error('[Meta-Agent] 基因进化失败', { error: e.message });
    }
  }

  private sleep(ms: number) { return new Promise<void>(resolve => setTimeout(resolve, ms)); }

  private getChannelCooldownRemaining(channelId: string): number {
    const state = this.channelFailureState.get(channelId);
    if (!state) return 0;

    if (state.cooldownUntil <= Date.now()) {
      if (state.count < this.channelFailureLimit) {
        this.channelFailureState.delete(channelId);
      } else {
        state.cooldownUntil = 0;
        this.channelFailureState.set(channelId, state);
      }
      return 0;
    }

    return Math.max(0, state.cooldownUntil - Date.now());
  }

  private async pauseAfterFailure(channelId: string, reason: string, defaultMs: number): Promise<void> {
    const state = this.channelFailureState.get(channelId) || { count: 0, cooldownUntil: 0, reason: '' };
    state.count += 1;
    state.reason = reason;

    let delayMs = defaultMs;
    if (state.count >= this.channelFailureLimit) {
      state.cooldownUntil = Date.now() + this.channelFailureCooldownMs;
      delayMs = this.channelFailureCooldownMs;
      SysLogService.warn(`[NeuralLoop][${channelId}] Failure budget exhausted (${state.count}). Entering cooldown for ${Math.ceil(delayMs / 60000)} minutes: ${reason}`);
    } else {
      state.cooldownUntil = 0;
      SysLogService.warn(`[NeuralLoop][${channelId}] Failure budget ${state.count}/${this.channelFailureLimit}: ${reason}`);
    }

    this.channelFailureState.set(channelId, state);
    this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
    await this.sleep(delayMs);
  }

  private isProviderCoolingDown(providerName: string): boolean {
    const cooldown = this.providerCooldowns.get(providerName);
    if (!cooldown) return false;

    if (cooldown.until <= Date.now()) {
      this.providerCooldowns.delete(providerName);
      return false;
    }

    return true;
  }

  private shouldCooldownProvider(message: string): boolean {
    const normalized = message.toLowerCase();
    return normalized.includes('requires login')
      || normalized.includes('not logged in')
      || normalized.includes('run login script first')
      || normalized.includes('ai assistant directory')
      || normalized.includes('redirected to the xiaoyunque home workspace')
      || normalized.includes('generic home/agent surface');
  }
}
