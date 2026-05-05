import { Telemetry } from './sensoryObserver';

export interface LearningConfidence {
  sampleSize: number;
  ageHours: number;
  confidence: number;
  sampleStatus: 'INSUFFICIENT_SAMPLE' | 'SCORABLE';
  minViews: number;
  minAgeHours: number;
  windowLabel: 'T_15M' | 'T_1H' | 'T_3H' | 'T_24H' | 'T_48H' | 'MATURE';
  nextCheckAt: number | null;
}

export class LearningConfidenceService {
  private static readonly minViews = 100;
  private static readonly minAgeHours = 6;

  public static evaluate(telemetry: Telemetry, publishedAt?: number | null): LearningConfidence {
    const sampleSize = Math.max(0, Number(telemetry.viewCount) || 0);
    const ageHours = publishedAt
      ? Math.max(0, (Date.now() - publishedAt) / 3_600_000)
      : 0;
    const viewConfidence = Math.min(1, sampleSize / LearningConfidenceService.minViews);
    const ageConfidence = Math.min(1, ageHours / LearningConfidenceService.minAgeHours);
    const confidence = Number(((viewConfidence * 0.72) + (ageConfidence * 0.28)).toFixed(3));
    const sampleStatus = confidence >= 0.65 ? 'SCORABLE' : 'INSUFFICIENT_SAMPLE';

    const window = LearningConfidenceService.resolveWindow(ageHours);

    return {
      sampleSize,
      ageHours: Number(ageHours.toFixed(2)),
      confidence,
      sampleStatus,
      minViews: LearningConfidenceService.minViews,
      minAgeHours: LearningConfidenceService.minAgeHours,
      windowLabel: window.label,
      nextCheckAt: sampleStatus === 'SCORABLE' ? null : window.nextCheckAt,
    };
  }

  private static resolveWindow(ageHours: number): { label: LearningConfidence['windowLabel']; nextCheckAt: number | null } {
    const now = Date.now();
    if (ageHours < 0.25) return { label: 'T_15M', nextCheckAt: now + Math.max(1, (0.25 - ageHours) * 3_600_000) };
    if (ageHours < 1) return { label: 'T_1H', nextCheckAt: now + (1 - ageHours) * 3_600_000 };
    if (ageHours < 3) return { label: 'T_3H', nextCheckAt: now + (3 - ageHours) * 3_600_000 };
    if (ageHours < 24) return { label: 'T_24H', nextCheckAt: now + (24 - ageHours) * 3_600_000 };
    if (ageHours < 48) return { label: 'T_48H', nextCheckAt: now + (48 - ageHours) * 3_600_000 };
    return { label: 'MATURE', nextCheckAt: null };
  }
}
