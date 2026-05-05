import { DatabaseService } from './databaseService';
import { RankedGene } from './GenomeSelectorService';
import { RetentionSnapshot } from './RetentionTelemetryService';

export interface GeneFitnessRecord {
  geneId: string;
  sourceChannel: string;
  status: 'elite' | 'active' | 'testing' | 'pruned';
  failureReasons: string[];
  selectionScore: number;
  retentionScore: number;
  lastApv: number;
  lastRetentionRate: number;
  lastTrendAlignment: number;
  sampleSize: number;
  confidence: number;
  firstSeenAt: number;
  updatedAt: number;
}

export class GenomeFitnessService {
  private db = DatabaseService.getInstance();

  public recordOutcome(gene: RankedGene, snapshot: RetentionSnapshot, evidence: { sampleSize?: number; confidence?: number } = {}): GeneFitnessRecord {
    const sampleSize = Math.max(0, evidence.sampleSize ?? snapshot.viewCount ?? 0);
    const confidence = Math.max(0, Math.min(1, evidence.confidence ?? 1));
    const status = this.classifyStatus(gene, snapshot, confidence);
    const failureReasons = this.inferFailureReasons(gene, snapshot, status);
    const existing = this.getFitnessMap().get(gene.id);
    const record: GeneFitnessRecord = {
      geneId: gene.id,
      sourceChannel: gene.sourceChannel,
      status,
      failureReasons,
      selectionScore: gene.selectionScore,
      retentionScore: gene.retentionScore,
      lastApv: gene.apv,
      lastRetentionRate: snapshot.retentionRate,
      lastTrendAlignment: snapshot.trendAlignment,
      sampleSize,
      confidence,
      firstSeenAt: existing?.firstSeenAt || Date.now(),
      updatedAt: Date.now()
    };

    this.db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(geneId) DO UPDATE SET
        status = excluded.status,
        failureReasons = excluded.failureReasons,
        selectionScore = excluded.selectionScore,
        retentionScore = excluded.retentionScore,
        lastApv = excluded.lastApv,
        lastRetentionRate = excluded.lastRetentionRate,
        lastTrendAlignment = excluded.lastTrendAlignment,
        sampleSize = excluded.sampleSize,
        confidence = excluded.confidence,
        firstSeenAt = COALESCE(gene_fitness.firstSeenAt, excluded.firstSeenAt),
        updatedAt = excluded.updatedAt
    `).run(
      record.geneId,
      record.sourceChannel,
      record.status,
      JSON.stringify(record.failureReasons),
      record.selectionScore,
      record.retentionScore,
      record.lastApv,
      record.lastRetentionRate,
      record.lastTrendAlignment,
      record.sampleSize,
      record.confidence,
      record.firstSeenAt,
      record.updatedAt
    );

    return record;
  }

  public recordTestingSample(gene: RankedGene, sampleSize: number, confidence: number): GeneFitnessRecord {
    const existing = this.getFitnessMap().get(gene.id);
    const record: GeneFitnessRecord = {
      geneId: gene.id,
      sourceChannel: gene.sourceChannel,
      status: 'testing',
      failureReasons: [],
      selectionScore: gene.selectionScore,
      retentionScore: gene.retentionScore,
      lastApv: gene.apv,
      lastRetentionRate: existing?.lastRetentionRate || 0,
      lastTrendAlignment: existing?.lastTrendAlignment || 0,
      sampleSize,
      confidence,
      firstSeenAt: existing?.firstSeenAt || Date.now(),
      updatedAt: Date.now(),
    };

    this.db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, sampleSize, confidence, firstSeenAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(geneId) DO UPDATE SET
        status = CASE WHEN gene_fitness.status = 'elite' THEN gene_fitness.status ELSE excluded.status END,
        failureReasons = excluded.failureReasons,
        selectionScore = excluded.selectionScore,
        retentionScore = excluded.retentionScore,
        lastApv = excluded.lastApv,
        sampleSize = excluded.sampleSize,
        confidence = excluded.confidence,
        firstSeenAt = COALESCE(gene_fitness.firstSeenAt, excluded.firstSeenAt),
        updatedAt = excluded.updatedAt
    `).run(
      record.geneId,
      record.sourceChannel,
      record.status,
      JSON.stringify(record.failureReasons),
      record.selectionScore,
      record.retentionScore,
      record.lastApv,
      record.lastRetentionRate,
      record.lastTrendAlignment,
      record.sampleSize,
      record.confidence,
      record.firstSeenAt,
      record.updatedAt
    );

    return record;
  }

  public getFitnessMap(): Map<string, GeneFitnessRecord> {
    const rows = this.db.prepare('SELECT * FROM gene_fitness').all() as Array<GeneFitnessRecord & { failureReasons: string | null }>;
    return new Map(rows.map((row) => [
      row.geneId,
      {
        ...row,
        failureReasons: row.failureReasons ? JSON.parse(row.failureReasons) : []
      }
    ]));
  }

  public getRecentFailureSummary(limit: number = 20): {
    topReasons: string[];
    summary: string;
  } {
    const rows = this.db.prepare(`
      SELECT failureReasons
      FROM gene_fitness
      WHERE status = 'pruned'
      ORDER BY updatedAt DESC
      LIMIT ?
    `).all(limit) as Array<{ failureReasons: string | null }>;

    const counts = new Map<string, number>();
    for (const row of rows) {
      const reasons = row.failureReasons ? JSON.parse(row.failureReasons) as string[] : [];
      for (const reason of reasons) {
        counts.set(reason, (counts.get(reason) || 0) + 1);
      }
    }

    const topReasons = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([reason]) => reason);

    return {
      topReasons,
      summary: topReasons.length > 0
        ? `Recent failure tags to avoid: ${topReasons.join(', ')}`
        : 'No recent failure tags recorded.'
    };
  }

  private classifyStatus(gene: RankedGene, snapshot: RetentionSnapshot, confidence: number): GeneFitnessRecord['status'] {
    if (confidence < 0.65) return 'testing';

    const eliteThreshold = gene.selectionScore >= 0.72 && snapshot.retentionRate >= 0.64;
    if (eliteThreshold) return 'elite';

    const pruneThreshold = gene.selectionScore < 0.38 || snapshot.retentionRate < 0.38;
    if (pruneThreshold) return 'pruned';

    return 'active';
  }

  private inferFailureReasons(
    gene: RankedGene,
    snapshot: RetentionSnapshot,
    status: GeneFitnessRecord['status']
  ): string[] {
    if (status !== 'pruned') return [];

    const reasons: string[] = [];
    if (snapshot.first3sHold < 0.45) reasons.push('low_hook');
    if (snapshot.trendAlignment < 0.4) reasons.push('weak_trend_match');
    if (snapshot.retentionRate < 0.4) reasons.push('poor_first3s_hold');
    if (gene.selectionScore < 0.38) reasons.push('low_selector_confidence');
    if (snapshot.avdPercent < 45) reasons.push('weak_watch_depth');

    return reasons.length > 0 ? reasons : ['unknown_decay'];
  }
}
