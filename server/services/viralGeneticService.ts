import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';

export interface DominantGene {
  id: string;
  sourceChannel: string;
  apv: number;
  keywords: string[];
  promptStructure: string;
  timestamp: number;
}

export class ViralGeneticService {
  private db = DatabaseService.getInstance();

  constructor() { }

  public getGenes(): DominantGene[] {
    try {
      const rows = this.db.prepare('SELECT * FROM viral_genes ORDER BY apv DESC LIMIT 10').all() as any[];
      return rows.map(row => ({
        ...row,
        keywords: JSON.parse(row.keywords)
      }));
    } catch (e) {
      return [];
    }
  }

  public extractAndInject(channelId: string, apv: number, content: any) {
    if (apv < 1.5) return; // Only extract from viral hits

    SysLogService.info(`[ViralGenetic] 🧬 Viral hit detected on ${channelId} (APV: ${apv.toFixed(2)}). Extracting dominant genes...`);

    // Simple extraction logic for keywords and structure
    const title = content.title || '';
    const keywords = title.split(' ').filter((w: string) => w.length > 4);
    if (keywords.length === 0) keywords.push('viral', 'trending');

    const promptStructure = `Inspired by viral hit: "${title}". Focus on high retention and dopamine triggers. Include keywords: ${keywords.join(', ')}.`;

    const newGene: DominantGene = {
      id: `GENE_${Date.now()}`,
      sourceChannel: channelId,
      apv,
      keywords,
      promptStructure,
      timestamp: Date.now()
    };

    try {
      this.db.prepare(`
        INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp) 
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(newGene.id, newGene.sourceChannel, newGene.apv, JSON.stringify(newGene.keywords), newGene.promptStructure, newGene.timestamp);

      SysLogService.info(`[ViralGenetic] 🧬 Dominant gene ${newGene.id} saved to Gene Bank in DB.`);
    } catch (error: any) {
      SysLogService.error(`[ViralGenetic] Failed to save gene ${newGene.id}`, { error: error.message });
    }
  }

  public getBestGene(): DominantGene | null {
    const genes = this.getGenes();
    if (genes.length === 0) return null;
    return genes[0]; // Return the highest APV gene
  }
}
