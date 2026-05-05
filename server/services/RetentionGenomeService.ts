import { TrendReport } from '../../src/services/TrendSensor';

export interface RetentionGenome {
  hookWindowSeconds: number;
  averageShotDurationSeconds: number;
  cutFrequency: 'surge' | 'pulse' | 'staircase';
  introFps: 24 | 30 | 48 | 60;
  peakFps: 30 | 48 | 60;
  patternInterruptSecond: number;
  payoffSecond: number;
  keywordCluster: string[];
  captionDensity: 'low' | 'medium' | 'high';
  loopClosure: 'question' | 'reveal' | 'cliffhanger';
}

export interface RetentionCurveScore {
  score: number;
  summary: string;
  leadingSignals: string[];
}

export class RetentionGenomeService {
  public createGenome(niche: string, trendReport: TrendReport, inheritedKeywords: string[] = []): RetentionGenome {
    const seedKeywords = [...trendReport.keywords, ...inheritedKeywords]
      .map(keyword => keyword.trim())
      .filter(Boolean)
      .slice(0, 6);

    const density = seedKeywords.length >= 5 ? 'high' : seedKeywords.length >= 3 ? 'medium' : 'low';
    const burst = this.estimateBurstiness(seedKeywords.join(' '));

    return {
      hookWindowSeconds: burst > 0.65 ? 1.1 : 1.6,
      averageShotDurationSeconds: burst > 0.65 ? 0.9 : 1.4,
      cutFrequency: burst > 0.72 ? 'surge' : burst > 0.48 ? 'pulse' : 'staircase',
      introFps: burst > 0.7 ? 60 : 30,
      peakFps: burst > 0.55 ? 60 : 48,
      patternInterruptSecond: burst > 0.55 ? 3.8 : 5.2,
      payoffSecond: burst > 0.55 ? 12.8 : 14.2,
      keywordCluster: seedKeywords.length > 0 ? seedKeywords : [niche, 'viral', 'retention'],
      captionDensity: density,
      loopClosure: burst > 0.6 ? 'cliffhanger' : 'reveal'
    };
  }

  public evolveGenome(
    genome: RetentionGenome,
    trendAlignment: number,
    predictedPotential: number
  ): RetentionGenome {
    const acceleration = Math.max(0, (trendAlignment + predictedPotential) / 2);

    return {
      ...genome,
      hookWindowSeconds: this.clamp(genome.hookWindowSeconds - (acceleration * 0.35), 0.8, 2.2),
      averageShotDurationSeconds: this.clamp(genome.averageShotDurationSeconds - (acceleration * 0.25), 0.6, 2.0),
      patternInterruptSecond: this.clamp(genome.patternInterruptSecond - (acceleration * 0.5), 2.8, 6.5),
      payoffSecond: this.clamp(genome.payoffSecond - (acceleration * 0.7), 10.5, 14.8),
      peakFps: acceleration > 0.7 ? 60 : genome.peakFps,
      captionDensity: acceleration > 0.75 ? 'high' : genome.captionDensity,
      loopClosure: acceleration > 0.7 ? 'cliffhanger' : genome.loopClosure
    };
  }

  public applyFailureMutation(genome: RetentionGenome, failureTags: string[] = []): RetentionGenome {
    const mutated = { ...genome, keywordCluster: [...genome.keywordCluster] };

    for (const tag of failureTags) {
      switch (tag) {
        case 'low_hook':
          mutated.hookWindowSeconds = this.clamp(mutated.hookWindowSeconds - 0.25, 0.8, 2.2);
          mutated.cutFrequency = 'surge';
          mutated.introFps = 60;
          break;
        case 'weak_trend_match':
          mutated.captionDensity = 'high';
          mutated.keywordCluster = this.expandKeywordCluster(mutated.keywordCluster, ['trending', 'viral', 'now']);
          break;
        case 'poor_first3s_hold':
          mutated.patternInterruptSecond = this.clamp(mutated.patternInterruptSecond - 0.8, 2.4, 6.5);
          mutated.averageShotDurationSeconds = this.clamp(mutated.averageShotDurationSeconds - 0.2, 0.6, 2.0);
          mutated.loopClosure = 'cliffhanger';
          break;
        case 'low_selector_confidence':
          mutated.loopClosure = 'question';
          mutated.captionDensity = 'high';
          break;
        case 'weak_watch_depth':
          mutated.payoffSecond = this.clamp(mutated.payoffSecond - 1.2, 9.8, 14.8);
          mutated.peakFps = 60;
          break;
        default:
          break;
      }
    }

    return mutated;
  }

  public compileDirective(genome: RetentionGenome): string {
    return [
      '[RETENTION_GENOME]',
      `Hook viewers inside ${genome.hookWindowSeconds.toFixed(1)}s with a ${genome.cutFrequency} cut cadence.`,
      `Start at ${genome.introFps}fps, spike to ${genome.peakFps}fps during emotional peaks.`,
      `Average shot duration should stay near ${genome.averageShotDurationSeconds.toFixed(1)}s.`,
      `Insert a pattern interrupt at ${genome.patternInterruptSecond.toFixed(1)}s.`,
      `Deliver the main payoff or twist by ${genome.payoffSecond.toFixed(1)}s.`,
      `Caption density: ${genome.captionDensity}.`,
      `Loop closure style: ${genome.loopClosure}.`,
      `Keyword cluster: ${genome.keywordCluster.join(', ')}.`
    ].join(' ');
  }

  public scoreCurve(
    genome: RetentionGenome,
    title: string,
    description: string,
    trendAlignment: number
  ): RetentionCurveScore {
    const semanticText = `${title} ${description}`.toLowerCase();
    const keywordHits = genome.keywordCluster.filter(keyword =>
      semanticText.includes(keyword.toLowerCase())
    ).length;

    const timingScore =
      (1 - Math.abs(genome.hookWindowSeconds - 1.3) / 1.3) * 0.35 +
      (1 - Math.abs(genome.patternInterruptSecond - 4.0) / 4.0) * 0.3 +
      (1 - Math.abs(genome.payoffSecond - 13.0) / 13.0) * 0.2;
    const semanticsScore = Math.min(1, keywordHits / Math.max(2, genome.keywordCluster.length * 0.5)) * 0.15;
    const trendScore = trendAlignment * 0.35;
    const rawScore = Math.max(0, timingScore + semanticsScore + trendScore);

    const leadingSignals = [
      `${genome.cutFrequency} cut cadence`,
      `${genome.introFps}->${genome.peakFps} fps ramp`,
      `${keywordHits}/${genome.keywordCluster.length} keyword matches`
    ];

    return {
      score: Math.min(1, rawScore),
      summary: `Retention curve projects ${Math.round(Math.min(1, rawScore) * 100)} / 100 with a ${genome.loopClosure} ending.`,
      leadingSignals
    };
  }

  private estimateBurstiness(text: string): number {
    const compact = text.replace(/\s+/g, '');
    if (!compact) return 0.45;

    const uppercaseRatio = (compact.match(/[A-Z]/g) || []).length / compact.length;
    const digitRatio = (compact.match(/[0-9]/g) || []).length / compact.length;
    const punctuationRatio = (compact.match(/[!?]/g) || []).length / Math.max(1, compact.length);
    return Math.min(1, 0.4 + uppercaseRatio + digitRatio + punctuationRatio * 4);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  private expandKeywordCluster(base: string[], additions: string[]): string[] {
    return [...new Set([...base, ...additions])].slice(0, 8);
  }
}
