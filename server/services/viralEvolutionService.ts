import { SysLogService } from './sysLogService';
import { DatabaseService } from './databaseService';
import { AIProviderFactory } from './AIProviderFactory';
import { DominantGene, ViralGeneticService } from './viralGeneticService';
import { TrendContext } from './TrendContextService';
import { RetentionGenome } from './RetentionGenomeService';

/**
 * ViralEvolutionService - The OpenEvolve Bridge for MCN Fleet.
 * Manages the population of content strategies and performs evolutionary mutations.
 */
export class ViralEvolutionService {
    private db = DatabaseService.getInstance();
    private geneticService = new ViralGeneticService();

    constructor() {}

    /**
     * Proposes the next evolved strategy for a specific channel/niche.
     * Uses crossover from top-performing genes.
     */
    public async proposeEvolvedStrategy(
        channelId: string,
        niche: string,
        trendContext?: TrendContext,
        retentionGenome?: RetentionGenome,
        failureContext?: string
    ): Promise<string> {
        const population = this.geneticService.getGenes(); // Returns top 10 genes
        
        if (population.length < 2) {
            SysLogService.info(`[ViralEvolution] Population too small for crossover. Using baseline.`);
            return this.geneticService.getBestGene()?.promptStructure || 'Focus on high retention and dopamine triggers.';
        }

        // Diverse Parent Selection (MAP-Elites inspired)
        // Select one Top Parent and one "Mutant/Diverse" Parent from the lower population
        const parent1 = population[0]; // Elite
        const randomIndex = Math.floor(Math.random() * (population.length - 2)) + 2;
        const parent2 = population[randomIndex]; // Diversity/Exploration

        SysLogService.info(`[ViralEvolution] 🧬 Initiating Crossover: ${parent1.id} x ${parent2.id} for ${channelId}`);

        const evolutionPrompt = `
[EVOLUTION DIRECTIVE: VIRAL ALIGNMENT]
You are a Genetic Content Strategist. Your goal is to improve the "Lethal Hook" of a YouTube content strategy.
You will combine two high-performing parent strategies (genes) to create a superior "Offspring" strategy.

PARENT GENE 1 (APV: ${parent1.apv.toFixed(2)}):
${parent1.promptStructure}

PARENT GENE 2 (APV: ${parent2.apv.toFixed(2)}):
${parent2.promptStructure}

[NICHE CONTEXT]
${niche}

[LIVE TREND CONTEXT]
${trendContext?.summary || 'No live trend signal available.'}
Trending keywords: ${(trendContext?.report.keywords || []).slice(0, 8).join(', ') || 'none'}

[RETENTION GENOME]
${retentionGenome ? JSON.stringify(retentionGenome) : 'No retention genome available.'}

[FAILURE IMMUNITY]
${failureContext || 'No recent failure tags recorded.'}

[EVOLUTION TASK: GENETIC RECOMBINATION]
1. CROSSOVER: Combine the [Hook] cadence of Parent 1 with the [Value Distribution] of Parent 2.
2. MUTATION: Introduce a 10% "Novelty Drift". Add one viral element NOT present in either parent.
3. ALGO-ALIGN: Maximize "Initial Physical Engagement" (IPE) and "Loop-Back Potential".
4. IMMUNITY: Explicitly avoid repeating any failure patterns named in [FAILURE IMMUNITY].
5. Output ONLY the new promptStructure string. No labels, no markdown.
`;

        try {
            const evolvedStrategy = await AIProviderFactory.executeWithFailover(evolutionPrompt);
            SysLogService.info(`[ViralEvolution] 🧬 Offspring Strategy Generated. Mutation Complete.`);
            return evolvedStrategy.trim();
        } catch (error: any) {
            SysLogService.error(`[ViralEvolution] Evolution failed, falling back to parent.`, { error: error.message });
            return parent1.promptStructure;
        }
    }

    /**
     * Stage 1 Evaluation: Multi-Dimensional Viral Matrix.
     * Predicts performance across CTR, Retention, and Novelty.
     */
    public async predictViralPotential(title: string, hook: string): Promise<{
        ctr: number,
        retention: number,
        diversity: number,
        combined: number
    }> {
        const predictionPrompt = `
[VIRAL PREDICTOR V1.0]
Analyze the following YouTube video Title and Hook. 
Rate its viral potential on a scale of 0.0 to 1.0 based on current algorithmic trends (2026).

TITLE: ${title}
HOOK: ${hook}

[PREDICTION CRITERIA]
- CTR: Clickability and information gap.
- RETENTION: Retention hook strength (0-1.5s).
- NOVELTY: Uniqueness compared to current trends.

Output ONLY a JSON object: {"ctr": 0.8, "retention": 0.9, "diversity": 0.7}.
`;

        try {
            const raw = await AIProviderFactory.executeWithFailover(predictionPrompt);
            const scores = this.parsePredictionScores(raw);
            const combined = (scores.ctr * 0.4) + (scores.retention * 0.5) + (scores.diversity * 0.1);
            return { ...scores, combined };
        } catch (e) {
            return { ctr: 0.5, retention: 0.5, diversity: 0.5, combined: 0.5 };
        }
    }

    private parsePredictionScores(raw: string): { ctr: number; retention: number; diversity: number } {
        const candidate = raw.trim();
        const jsonCandidate = this.extractJsonObject(candidate) || candidate;
        const parsed = JSON.parse(jsonCandidate);

        return {
            ctr: this.normalizeScore(parsed?.ctr),
            retention: this.normalizeScore(parsed?.retention),
            diversity: this.normalizeScore(parsed?.diversity)
        };
    }

    private extractJsonObject(raw: string): string | null {
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start === -1 || end === -1 || end <= start) {
            return null;
        }
        return raw.slice(start, end + 1);
    }

    private normalizeScore(value: unknown): number {
        const numeric = typeof value === 'number' ? value : Number(value);
        if (!Number.isFinite(numeric)) {
            return 0.5;
        }
        return Math.max(0, Math.min(1, numeric));
    }
}
