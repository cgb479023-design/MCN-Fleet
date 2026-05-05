import { DominantGene } from './viralGeneticService';
import { RetentionTelemetryService } from './RetentionTelemetryService';

export interface RankedGene extends DominantGene {
  selectionScore: number;
  retentionScore: number;
  fitnessStatus?: 'elite' | 'active' | 'testing' | 'pruned';
}

export class GenomeSelectorService {
  private retentionTelemetry = new RetentionTelemetryService();

  public rankGenes(
    genes: DominantGene[],
    nicheKeywords: string[] = [],
    fitnessMap: Map<string, { status: 'elite' | 'active' | 'testing' | 'pruned' }> = new Map()
  ): RankedGene[] {
    return genes
      .map((gene) => {
        const snapshot = this.retentionTelemetry.getLatestSnapshot(gene.sourceChannel);
        const retentionScore = snapshot
          ? (snapshot.retentionRate * 0.45) +
            ((snapshot.avdPercent / 100) * 0.2) +
            (snapshot.first3sHold * 0.2) +
            (snapshot.trendAlignment * 0.15)
          : 0.35;

        const keywordOverlap = this.keywordOverlapScore(gene.keywords, nicheKeywords);
        const apvScore = Math.min(1, gene.apv / 4);
        const freshnessScore = this.freshnessScore(gene.timestamp);
        const fitnessStatus = fitnessMap.get(gene.id)?.status;
        const fitnessBoost = fitnessStatus === 'elite' ? 0.12 : fitnessStatus === 'testing' ? -0.04 : fitnessStatus === 'pruned' ? -0.18 : 0;
        const selectionScore = (retentionScore * 0.45) + (apvScore * 0.3) + (keywordOverlap * 0.15) + (freshnessScore * 0.1) + fitnessBoost;

        return {
          ...gene,
          selectionScore: Math.max(0, Math.min(1, selectionScore)),
          retentionScore,
          fitnessStatus
        };
      })
      .filter((gene) => gene.fitnessStatus !== 'pruned')
      .sort((a, b) => b.selectionScore - a.selectionScore);
  }

  public pickBestGene(
    genes: DominantGene[],
    nicheKeywords: string[] = [],
    fitnessMap: Map<string, { status: 'elite' | 'active' | 'testing' | 'pruned' }> = new Map()
  ): RankedGene | null {
    const ranked = this.rankGenes(genes, nicheKeywords, fitnessMap);
    return ranked[0] || null;
  }

  private keywordOverlapScore(geneKeywords: string[], nicheKeywords: string[]): number {
    if (geneKeywords.length === 0 || nicheKeywords.length === 0) return 0;

    const normalizedGene = geneKeywords.map(this.normalize);
    const normalizedNiche = nicheKeywords.map(this.normalize);
    const hits = normalizedGene.filter(keyword => normalizedNiche.some(niche => niche.includes(keyword) || keyword.includes(niche))).length;
    return Math.min(1, hits / Math.max(1, Math.min(normalizedGene.length, 4)));
  }

  private freshnessScore(timestamp: number): number {
    const ageDays = Math.max(0, (Date.now() - timestamp) / (1000 * 60 * 60 * 24));
    return Math.max(0.2, 1 - (ageDays / 30));
  }

  private normalize(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
}
