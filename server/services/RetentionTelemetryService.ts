import { Telemetry } from './sensoryObserver';
import { DatabaseService } from './databaseService';
import { RetentionCurveScore, RetentionGenome } from './RetentionGenomeService';

export interface RetentionSnapshot {
  id: string;
  channelId: string;
  videoUrl: string;
  retentionRate: number;
  avdPercent: number;
  first3sHold: number;
  completionRate: number;
  engagementVelocity: number;
  likeRate: number;
  commentRate: number;
  trendAlignment: number;
  genomeSignature: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  telemetrySource?: string | null;
  firstHourVelocity?: number | null;
  shortsFeedShare?: number | null;
  rewatchRatio?: number | null;
  studioMetricConfidence?: number | null;
  rawTelemetryJson?: string | null;
  createdAt: number;
}

export class RetentionTelemetryService {
  private db = DatabaseService.getInstance();

  public recordSnapshot(
    channelId: string,
    videoUrl: string,
    telemetry: Telemetry,
    genome: RetentionGenome,
    curve: RetentionCurveScore,
    trendAlignment: number
  ): RetentionSnapshot {
    const likeRate = telemetry.viewCount > 0 ? telemetry.likeCount / telemetry.viewCount : 0;
    const commentRate = telemetry.viewCount > 0 ? telemetry.commentCount / telemetry.viewCount : 0;
    const engagementVelocity = Math.min(1, likeRate * 18 + commentRate * 40);
    const proxyRetentionRate = this.clamp((curve.score * 0.55) + (engagementVelocity * 0.25) + (trendAlignment * 0.2), 0.2, 0.98);
    const retentionRate = typeof telemetry.retentionRate === 'number'
      ? this.clamp((telemetry.retentionRate * 0.72) + (proxyRetentionRate * 0.28), 0.2, 0.98)
      : proxyRetentionRate;
    const avdPercent = typeof telemetry.avdPercent === 'number'
      ? this.clamp(telemetry.avdPercent, 18, 100)
      : this.clamp((retentionRate * 100 * 0.72) + (telemetry.videoDurationSeconds <= 20 ? 18 : 10), 18, 95);
    const first3sHold = typeof telemetry.first3sHold === 'number'
      ? this.clamp(telemetry.first3sHold, 0.25, 0.99)
      : this.clamp(retentionRate + 0.12 + (genome.hookWindowSeconds <= 1.3 ? 0.06 : 0), 0.25, 0.99);
    const completionRate = typeof telemetry.completionRate === 'number'
      ? this.clamp(telemetry.completionRate, 0.12, 0.95)
      : this.clamp((retentionRate * 0.7) + (curve.score * 0.25), 0.12, 0.9);

    const snapshot: RetentionSnapshot = {
      id: `RET_${Date.now()}`,
      channelId,
      videoUrl,
      retentionRate,
      avdPercent,
      first3sHold,
      completionRate,
      engagementVelocity,
      likeRate,
      commentRate,
      trendAlignment,
      genomeSignature: JSON.stringify(genome),
      viewCount: telemetry.viewCount,
      likeCount: telemetry.likeCount,
      commentCount: telemetry.commentCount,
      telemetrySource: telemetry.source || null,
      firstHourVelocity: typeof telemetry.firstHourVelocity === 'number' ? telemetry.firstHourVelocity : null,
      shortsFeedShare: typeof telemetry.shortsFeedShare === 'number' ? telemetry.shortsFeedShare : null,
      rewatchRatio: typeof telemetry.rewatchRatio === 'number' ? telemetry.rewatchRatio : null,
      studioMetricConfidence: typeof telemetry.studioMetricConfidence === 'number' ? telemetry.studioMetricConfidence : null,
      rawTelemetryJson: JSON.stringify({
        source: telemetry.source || null,
        firstHourVelocity: telemetry.firstHourVelocity ?? null,
        shortsFeedShare: telemetry.shortsFeedShare ?? null,
        rewatchRatio: telemetry.rewatchRatio ?? null,
        studioMetricConfidence: telemetry.studioMetricConfidence ?? null,
      }),
      createdAt: Date.now()
    };

    this.db.prepare(`
      INSERT INTO retention_snapshots (
        id, channelId, videoUrl, retentionRate, avdPercent, first3sHold, completionRate,
        engagementVelocity, likeRate, commentRate, trendAlignment, genomeSignature,
        viewCount, likeCount, commentCount, telemetrySource, firstHourVelocity, shortsFeedShare,
        rewatchRatio, studioMetricConfidence, rawTelemetryJson, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      snapshot.id,
      snapshot.channelId,
      snapshot.videoUrl,
      snapshot.retentionRate,
      snapshot.avdPercent,
      snapshot.first3sHold,
      snapshot.completionRate,
      snapshot.engagementVelocity,
      snapshot.likeRate,
      snapshot.commentRate,
      snapshot.trendAlignment,
      snapshot.genomeSignature,
      snapshot.viewCount,
      snapshot.likeCount,
      snapshot.commentCount,
      snapshot.telemetrySource,
      snapshot.firstHourVelocity,
      snapshot.shortsFeedShare,
      snapshot.rewatchRatio,
      snapshot.studioMetricConfidence,
      snapshot.rawTelemetryJson,
      snapshot.createdAt
    );

    return snapshot;
  }

  public getLatestSnapshot(channelId: string): RetentionSnapshot | null {
    const row = this.db.prepare(`
      SELECT * FROM retention_snapshots WHERE channelId = ? ORDER BY createdAt DESC LIMIT 1
    `).get(channelId) as RetentionSnapshot | undefined;
    return row || null;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }
}
