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
        sourceChannel: row.sourceChannel || row.sourceChannelId,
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

    const retentionSignature = content.retentionSummary || content.videoPrompt || '';
    const promptStructure = `Inspired by viral hit: "${title}". Focus on high retention and dopamine triggers. Include keywords: ${keywords.join(', ')}. Retention signature: ${retentionSignature}`.trim();

    const newGene: DominantGene = {
      id: `GENE_${Date.now()}`,
      sourceChannel: channelId,
      apv,
      keywords,
      promptStructure,
      timestamp: Date.now()
    };

    try {
      const columns = this.getViralGeneColumns();
      if (columns.has('sourceChannelId')) {
        this.ensureLegacyChannelMirror(newGene.sourceChannel);
        this.db.prepare(`
          INSERT INTO viral_genes (id, sourceChannelId, sourceChannel, apv, keywords, promptStructure, timestamp)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            sourceChannelId = excluded.sourceChannelId,
            sourceChannel = excluded.sourceChannel,
            apv = excluded.apv,
            keywords = excluded.keywords,
            promptStructure = excluded.promptStructure,
            timestamp = excluded.timestamp
        `).run(newGene.id, newGene.sourceChannel, newGene.sourceChannel, newGene.apv, JSON.stringify(newGene.keywords), newGene.promptStructure, newGene.timestamp);
      } else {
        this.db.prepare(`
          INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            sourceChannel = excluded.sourceChannel,
            apv = excluded.apv,
            keywords = excluded.keywords,
            promptStructure = excluded.promptStructure,
            timestamp = excluded.timestamp
        `).run(newGene.id, newGene.sourceChannel, newGene.apv, JSON.stringify(newGene.keywords), newGene.promptStructure, newGene.timestamp);
      }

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

  private getViralGeneColumns(): Set<string> {
    const info = this.db.prepare('PRAGMA table_info(viral_genes)').all() as Array<{ name: string }>;
    return new Set(info.map(column => column.name));
  }

  private ensureLegacyChannelMirror(channelId: string): void {
    const table = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'Channel'").get() as { name?: string } | undefined;
    if (!table) return;

    const existing = this.db.prepare('SELECT id FROM Channel WHERE id = ?').get(channelId);
    if (existing) return;

    const channel = this.db.prepare('SELECT * FROM channels WHERE id = ?').get(channelId) as any;
    this.db.prepare(`
      INSERT INTO Channel
      (id, name, niche, uploadFrequencyHours, lastUploadTime, status, survivalTier, parentId, birthTime, geneticSoul, lifecycleState)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      channelId,
      channel?.name || channelId,
      channel?.niche || 'AI Tech',
      channel?.uploadFrequencyHours || 24,
      channel?.lastUploadTime || null,
      channel?.status || 'active',
      channel?.survivalTier || 'NORMAL',
      channel?.parentId || null,
      channel?.birthTime || null,
      channel?.geneticSoul || null,
      channel?.lifecycleState || 'THINK'
    );
  }
}
