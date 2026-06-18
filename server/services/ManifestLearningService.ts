import { DatabaseService } from './databaseService';
import { FleetManager } from './fleetManager';
import { GenomeFitnessService } from './GenomeFitnessService';
import { GenomeSelectorService, type RankedGene } from './GenomeSelectorService';
import { RetentionGenomeService } from './RetentionGenomeService';
import { RetentionTelemetryService } from './RetentionTelemetryService';
import { SensoryObserver } from './sensoryObserver';
import { StudioAnalyticsService } from './StudioAnalyticsService';
import { SysLogService } from './sysLogService';
import { TrendContextService } from './TrendContextService';
import { ViralGeneticService } from './viralGeneticService';
import { LearningConfidenceService } from './LearningConfidenceService';

interface ManifestLike {
  id: string;
  channelId?: string;
  title?: string;
  description?: string;
  pinnedComment?: string;
  videoPrompt?: string;
  videoPath?: string;
  youtubeUrl?: string;
  youtubeVideoId?: string;
  sourceGeneId?: string;
  genomeSignature?: string;
  learningStatus?: string;
  publishedAt?: number | null;
}

export class ManifestLearningService {
  private db = DatabaseService.getInstance();
  private fleetManager = new FleetManager();
  private sensory = new SensoryObserver();
  private studioAnalytics = new StudioAnalyticsService();
  private trendContext = new TrendContextService();
  private retentionGenome = new RetentionGenomeService();
  private retentionTelemetry = new RetentionTelemetryService();
  private genomeFitness = new GenomeFitnessService();
  private viralGenetic = new ViralGeneticService();
  private genomeSelector = new GenomeSelectorService();

  public async observePublishedManifest(manifest: ManifestLike): Promise<void> {
    const manifestId = manifest.id || 'UNKNOWN_MANIFEST';
    if (process.env.E2E_REAL_MODE === 'false') {
      SysLogService.warn(`[ManifestLearning] Non-REAL_MODE: Bypassing learning pass for ${manifestId}`);
      
      const channelId = manifest.channelId || 'KAREN_AI';
      const videoUrl = manifest.videoPath || manifest.youtubeUrl || `https://youtu.be/synth_${manifestId}`;

      const mockGenome = this.parseGenomeSignature(manifest.genomeSignature) || {
        hookWindowSeconds: 0.8,
        averageShotDurationSeconds: 1.2,
        cutFrequency: 'surge',
        introFps: 60,
        peakFps: 60,
        patternInterruptSecond: 1.2,
        payoffSecond: 6,
        keywordCluster: [],
        captionDensity: 'high',
        loopClosure: true
      };
      
      const mockTelemetry = {
        viewCount: 1500,
        likeCount: 150,
        commentCount: 15,
        videoDurationSeconds: 9,
        retentionRate: 0.75,
        avdPercent: 78,
        first3sHold: 0.82,
        completionRate: 0.65,
        source: 'synthetic_telemetry',
        realApv: 1.35
      };

      const mockCurve = {
        score: 0.85,
        summary: {
          hookHoldRate: 0.82,
          retentionRate: 0.75,
          avdPercent: 78,
          completionRate: 0.65
        }
      };

      this.retentionTelemetry.recordSnapshot(
        channelId,
        videoUrl,
        mockTelemetry as any,
        mockGenome as any,
        mockCurve as any,
        0.9
      );

      this.db.prepare(`
        UPDATE manifests
        SET learningStatus = ?,
            learningSampleStatus = ?,
            learningConfidence = ?,
            learningSampleSize = ?,
            learningWindow = ?,
            learningDueAt = ?,
            lastCheckedAt = ?,
            updatedAt = ?
        WHERE id = ?
      `).run('COMPLETED', 'HIGH', 1.0, 1500, 'SyntheticWindow', null, Date.now(), Date.now(), manifestId);
      
      SysLogService.info(`[ManifestLearning] Observation complete (Mocked) for ${manifestId}.`);
      return;
    }

    const channelId = manifest.channelId || 'KAREN_AI';
    const videoUrl = manifest.videoPath || manifest.youtubeUrl;

    if (!videoUrl) {
      SysLogService.warn(`[ManifestLearning] ${manifestId} has no videoPath. Skipping learning pass.`);
      this.db.prepare(`
        UPDATE manifests
        SET learningStatus = ?,
            lastError = ?,
            leaseUntil = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run('FAILED', 'Learning requires a public youtubeUrl or videoPath.', Date.now(), manifestId);
      return;
    }

    this.db.prepare('UPDATE manifests SET learningStatus = ?, updatedAt = ? WHERE id = ?').run('PROCESSING', Date.now(), manifestId);

    const channel = this.fleetManager.getChannels().find(c => c.id === channelId);
    const niche = channel?.niche || 'Cyberpunk Tech Reviews';
    const candidateText = [
      manifest.title || '',
      manifest.description || '',
      manifest.pinnedComment || '',
      manifest.videoPrompt || ''
    ].filter(Boolean).join(' ');

    SysLogService.info(`[ManifestLearning] Starting post-publish observation for ${manifestId} (${channelId}).`);

    try {
      const trend = await this.trendContext.getContext(niche, candidateText);
      const baseGenome = this.parseGenomeSignature(manifest.genomeSignature)
        || this.retentionGenome.createGenome(niche, trend.report, []);
      const curve = this.retentionGenome.scoreCurve(
        baseGenome,
        manifest.title || '',
        manifest.description || '',
        trend.trendAlignment
      );
      const studioTelemetry = await this.studioAnalytics.collectForManifest({
        id: manifestId,
        title: manifest.title,
        youtubeUrl: manifest.youtubeUrl || manifest.videoPath,
        youtubeVideoId: manifest.youtubeVideoId,
        publishedAt: manifest.publishedAt
      });
      const telemetry = studioTelemetry?.telemetry || await this.sensory.observe(videoUrl);
      const learningConfidence = LearningConfidenceService.evaluate(telemetry, manifest.publishedAt);
      const snapshot = this.retentionTelemetry.recordSnapshot(
        channelId,
        videoUrl,
        telemetry,
        baseGenome,
        curve,
        trend.trendAlignment
      );

      this.db.prepare(`
        UPDATE manifests
        SET learningSampleStatus = ?,
            learningConfidence = ?,
            learningSampleSize = ?,
            learningWindow = ?,
            learningDueAt = ?,
            lastCheckedAt = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(
        learningConfidence.sampleStatus,
        learningConfidence.confidence,
        learningConfidence.sampleSize,
        learningConfidence.windowLabel,
        learningConfidence.nextCheckAt,
        Date.now(),
        Date.now(),
        manifestId
      );

      const knownGene = manifest.sourceGeneId
        ? this.genomeSelector
          .rankGenes(this.viralGenetic.getGenes(), trend.report.keywords, this.genomeFitness.getFitnessMap())
          .find(gene => gene.id === manifest.sourceGeneId)
          || this.resolveSourceGene(manifest.sourceGeneId)
        : null;

      if (learningConfidence.sampleStatus === 'INSUFFICIENT_SAMPLE') {
        if (knownGene) {
          const record = this.genomeFitness.recordTestingSample(
            knownGene,
            learningConfidence.sampleSize,
            learningConfidence.confidence
          );
          SysLogService.info(
            `[ManifestLearning] Deferred gene scoring for ${manifestId}: ${record.geneId} sample=${learningConfidence.sampleSize} confidence=${learningConfidence.confidence}.`
          );
        }

        this.db.prepare(`
          UPDATE manifests
          SET learningStatus = ?,
              learningDueAt = ?,
              leaseUntil = NULL,
              updatedAt = ?
          WHERE id = ?
        `).run('INSUFFICIENT_SAMPLE', learningConfidence.nextCheckAt, Date.now(), manifestId);
        SysLogService.info(
          `[ManifestLearning] Deferred scoring for ${manifestId}: sample=${learningConfidence.sampleSize} confidence=${learningConfidence.confidence}.`
        );
        return;
      }

      this.viralGenetic.extractAndInject(channelId, telemetry.realApv, {
        title: manifest.title,
        videoPrompt: manifest.videoPrompt,
        retentionSummary: curve.summary
      });

      if (knownGene) {
        const record = this.genomeFitness.recordOutcome(knownGene, snapshot, {
          sampleSize: learningConfidence.sampleSize,
          confidence: learningConfidence.confidence,
        });
        SysLogService.info(
          `[ManifestLearning] Gene fitness updated from manifest ${manifestId}: ${record.geneId} -> ${record.status}.`
        );
      }

      this.db.prepare('UPDATE manifests SET learningStatus = ?, learningDueAt = NULL, leaseUntil = NULL, updatedAt = ? WHERE id = ?').run('COMPLETED', Date.now(), manifestId);
      SysLogService.info(
        `[ManifestLearning] Observation complete for ${manifestId}. Retention=${snapshot.retentionRate.toFixed(2)} APV=${telemetry.realApv.toFixed(2)}`
      );
    } catch (error: any) {
      this.db.prepare('UPDATE manifests SET learningStatus = ?, leaseUntil = NULL, updatedAt = ? WHERE id = ?').run('FAILED', Date.now(), manifestId);
      throw error;
    }
  }

  private parseGenomeSignature(value?: string): ReturnType<RetentionGenomeService['createGenome']> | null {
    if (!value) return null;

    try {
      const parsed = JSON.parse(value);
      const requiredKeys = [
        'hookWindowSeconds',
        'averageShotDurationSeconds',
        'cutFrequency',
        'introFps',
        'peakFps',
        'patternInterruptSecond',
        'payoffSecond',
        'keywordCluster',
        'captionDensity',
        'loopClosure'
      ];
      const valid = requiredKeys.every(key => Object.prototype.hasOwnProperty.call(parsed, key))
        && Array.isArray(parsed.keywordCluster);

      return valid ? parsed : null;
    } catch {
      return null;
    }
  }

  private resolveSourceGene(geneId: string): RankedGene | null {
    const fitness = this.genomeFitness.getFitnessMap().get(geneId);
    const row = this.db.prepare('SELECT * FROM viral_genes WHERE id = ?').get(geneId) as any;
    if (!row && !fitness) return null;

    let keywords: string[] = [];
    try {
      keywords = row?.keywords ? JSON.parse(row.keywords) : [];
    } catch {
      keywords = [];
    }

    return {
      id: geneId,
      sourceChannel: row?.sourceChannel || fitness?.sourceChannel || 'KAREN_AI',
      apv: Number(row?.apv ?? fitness?.lastApv ?? 0),
      keywords,
      promptStructure: row?.promptStructure || '',
      timestamp: Number(row?.timestamp ?? fitness?.updatedAt ?? Date.now()),
      selectionScore: Number(fitness?.selectionScore ?? 0.35),
      retentionScore: Number(fitness?.retentionScore ?? 0.35),
      fitnessStatus: fitness?.status,
    };
  }
}
