import { DatabaseService } from './databaseService';

export interface ExperimentArmSummary {
  experimentId: string;
  experimentArm: string;
  total: number;
  generated: number;
  published: number;
  qualityPassed: number;
  learningComplete: number;
  insufficientSample: number;
  failed: number;
  avgConfidence: number;
  avgSampleSize: number;
  avgRetention: number;
  winRate: number;
  recommendation: 'PROMOTE' | 'KEEP_TESTING' | 'PAUSE';
}

export class ExperimentAnalyticsService {
  private db = DatabaseService.getInstance();

  public summarize(limit: number = 24): ExperimentArmSummary[] {
    const rows = this.db.prepare(`
      SELECT
        m.experimentId,
        m.experimentArm,
        m.status,
        m.assetQualityStatus,
        m.learningStatus,
        m.learningConfidence,
        m.learningSampleSize,
        gf.status AS fitnessStatus,
        gf.lastRetentionRate
      FROM manifests m
      LEFT JOIN gene_fitness gf ON gf.geneId = m.sourceGeneId
      WHERE m.experimentId IS NOT NULL
        AND m.experimentArm IS NOT NULL
      ORDER BY COALESCE(m.updatedAt, m.timestamp, 0) DESC
      LIMIT 500
    `).all() as any[];

    const groups = new Map<string, any[]>();
    for (const row of rows) {
      const key = `${row.experimentId}::${row.experimentArm}`;
      const group = groups.get(key) || [];
      group.push(row);
      groups.set(key, group);
    }

    return [...groups.values()]
      .map(group => this.summarizeGroup(group))
      .sort((a, b) => b.winRate - a.winRate || b.avgConfidence - a.avgConfidence || b.total - a.total)
      .slice(0, limit);
  }

  private summarizeGroup(group: any[]): ExperimentArmSummary {
    const total = group.length;
    const generated = group.filter(row => ['GENERATED_ASSET', 'UPLOADING_DOM', 'SCHEDULED', 'PUBLISH_VERIFYING', 'PUBLISHED'].includes(String(row.status || '').toUpperCase())).length;
    const published = group.filter(row => String(row.status || '').toUpperCase() === 'PUBLISHED').length;
    const qualityPassed = group.filter(row => String(row.assetQualityStatus || '').toUpperCase() === 'PASSED').length;
    const learningComplete = group.filter(row => String(row.learningStatus || '').toUpperCase() === 'COMPLETED').length;
    const insufficientSample = group.filter(row => String(row.learningStatus || '').toUpperCase() === 'INSUFFICIENT_SAMPLE').length;
    const failed = group.filter(row => /FAILED|NEEDS_REVIEW/i.test(String(row.status || ''))).length;
    const avgConfidence = this.average(group.map(row => this.numericOrNull(row.learningConfidence)));
    const avgSampleSize = this.average(group.map(row => this.numericOrNull(row.learningSampleSize)));
    const avgRetention = this.average(group.map(row => this.numericOrNull(row.lastRetentionRate)));
    const failurePenalty = failed / Math.max(1, total);
    const winRate = Number((
      (qualityPassed / Math.max(1, total)) * 0.25
      + (published / Math.max(1, total)) * 0.25
      + avgConfidence * 0.3
      + (learningComplete / Math.max(1, total)) * 0.2
      - failurePenalty * 0.25
    ).toFixed(3));

    return {
      experimentId: group[0].experimentId,
      experimentArm: group[0].experimentArm,
      total,
      generated,
      published,
      qualityPassed,
      learningComplete,
      insufficientSample,
      failed,
      avgConfidence,
      avgSampleSize,
      avgRetention,
      winRate,
      recommendation: this.recommend(total, learningComplete, avgConfidence, winRate, failed),
    };
  }

  private recommend(total: number, learningComplete: number, confidence: number, winRate: number, failed: number): ExperimentArmSummary['recommendation'] {
    if (total >= 3 && failed / total > 0.5) return 'PAUSE';
    if (total >= 3 && learningComplete >= 2 && confidence >= 0.65 && winRate >= 0.68) return 'PROMOTE';
    return 'KEEP_TESTING';
  }

  private average(values: Array<number | null>): number {
    const usable = values.filter((value): value is number => value !== null && Number.isFinite(value));
    if (!usable.length) return 0;
    return Number((usable.reduce((sum, value) => sum + value, 0) / usable.length).toFixed(3));
  }

  private numericOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
}
