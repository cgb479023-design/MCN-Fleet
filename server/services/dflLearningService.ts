import crypto from 'crypto';
import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';

export interface DflPrediction {
  id: string;
  manifestId: string;
  theme: string;
  hookType: string;
  predictedViews: number;
  predictedRetention: number;
  predictedCtr: number;
  timestamp: number;
}

export interface DflActual {
  id: string;
  manifestId: string;
  actualViews: number;
  actualRetention: number;
  actualCtr: number;
  timestamp: number;
}

export interface DflComparison {
  id: string;
  manifestId: string;
  viewsDelta: number;
  retentionDelta: number;
  ctrDelta: number;
  accuracyScore: number;
  timestamp: number;
}

export interface DflWeight {
  key: string;
  weight: number;
  sampleSize: number;
  updatedAt: number;
}

export class DflLearningService {
  private static db = DatabaseService.getInstance();
  private static readonly LEARNING_RATE = 0.2;

  /**
   * Records the initial LLM performance predictions for a generated video manifest.
   */
  public static recordPrediction(
    manifestId: string,
    theme: string,
    hookType: string,
    predictedViews: number,
    predictedRetention: number,
    predictedCtr: number
  ): void {
    try {
      const db = this.db;
      const id = `PRED_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const timestamp = Math.floor(Date.now() / 1000);

      db.prepare(`
        INSERT OR REPLACE INTO dfl_predictions (
          id, manifestId, theme, hookType, predictedViews, predictedRetention, predictedCtr, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, manifestId, theme, hookType, predictedViews, predictedRetention, predictedCtr, timestamp);

      SysLogService.info(`[DFL] Recorded prediction for manifest ${manifestId}: theme=${theme}, hook=${hookType}, views=${predictedViews}, retention=${predictedRetention}, CTR=${predictedCtr}`);
    } catch (error: any) {
      SysLogService.error('[DFL] Failed to record prediction', { manifestId, error: error.message });
    }
  }

  /**
   * Records actual analytics performance metrics and updates learning loop weights.
   */
  public static recordActualPerformance(
    manifestId: string,
    actualViews: number,
    actualRetention: number,
    actualCtr: number
  ): void {
    try {
      const db = this.db;
      const id = `ACT_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const timestamp = Math.floor(Date.now() / 1000);

      // 1. Insert actual performance snapshot
      db.prepare(`
        INSERT OR REPLACE INTO dfl_actuals (
          id, manifestId, actualViews, actualRetention, actualCtr, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, manifestId, actualViews, actualRetention, actualCtr, timestamp);

      // 2. Fetch corresponding prediction
      const prediction = db.prepare(`
        SELECT theme, hookType, predictedViews, predictedRetention, predictedCtr 
        FROM dfl_predictions 
        WHERE manifestId = ?
      `).get(manifestId) as { theme: string; hookType: string; predictedViews: number; predictedRetention: number; predictedCtr: number } | undefined;

      if (!prediction) {
        SysLogService.warn(`[DFL] Actual performance recorded for ${manifestId}, but no prediction was found. Skipping comparison and weight updates.`);
        return;
      }

      // 3. Compute deltas & accuracy score
      const viewsDelta = actualViews - prediction.predictedViews;
      const retentionDelta = actualRetention - prediction.predictedRetention;
      const ctrDelta = actualCtr - prediction.predictedCtr;

      // Accuracy score: 0.0 to 1.0 (mean of bounded accuracies for views, CTR, and retention)
      const viewsAcc = Math.max(0, 1 - Math.abs(viewsDelta) / Math.max(prediction.predictedViews, 1));
      const retentionAcc = Math.max(0, 1 - Math.abs(retentionDelta) / Math.max(prediction.predictedRetention, 0.01));
      const ctrAcc = Math.max(0, 1 - Math.abs(ctrDelta) / Math.max(prediction.predictedCtr, 0.01));
      const accuracyScore = parseFloat(((viewsAcc + retentionAcc + ctrAcc) / 3).toFixed(4));

      const compId = `COMP_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      db.prepare(`
        INSERT OR REPLACE INTO dfl_comparisons (
          id, manifestId, viewsDelta, retentionDelta, ctrDelta, accuracyScore, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(compId, manifestId, viewsDelta, retentionDelta, ctrDelta, accuracyScore, timestamp);

      SysLogService.info(`[DFL] Recorded comparison for manifest ${manifestId}: Accuracy=${(accuracyScore * 100).toFixed(1)}%, ViewsDelta=${viewsDelta}, CtrDelta=${ctrDelta.toFixed(4)}`);

      // 4. Update weights for theme & hook
      this.updateWeight(`theme:${prediction.theme}`, actualCtr);
      this.updateWeight(`hook:${prediction.hookType}`, actualCtr);
    } catch (error: any) {
      SysLogService.error('[DFL] Failed to record actual performance', { manifestId, error: error.message });
    }
  }

  /**
   * Helper to perform reinforcement weight updates on specific parameters.
   */
  private static updateWeight(key: string, feedbackValue: number): void {
    try {
      const db = this.db;
      const row = db.prepare('SELECT weight, sampleSize FROM dfl_weights WHERE key = ?').get(key) as { weight: number; sampleSize: number } | undefined;

      let currentWeight = 0.05; // Default initial CTR weight is 5%
      let currentSample = 0;

      if (row) {
        currentWeight = row.weight;
        currentSample = row.sampleSize;
      }

      // Reinforcement learning update: newWeight = currentWeight + alpha * (feedback - currentWeight)
      const newWeight = parseFloat((currentWeight + this.LEARNING_RATE * (feedbackValue - currentWeight)).toFixed(6));
      const newSample = currentSample + 1;
      const now = Math.floor(Date.now() / 1000);

      db.prepare(`
        INSERT OR REPLACE INTO dfl_weights (key, weight, sampleSize, updatedAt)
        VALUES (?, ?, ?, ?)
      `).run(key, newWeight, newSample, now);

      SysLogService.info(`[DFL] Updated weight for "${key}": ${currentWeight.toFixed(4)} -> ${newWeight.toFixed(4)} (Sample size: ${newSample})`);
    } catch (error: any) {
      SysLogService.error('[DFL] Failed to update weight', { key, error: error.message });
    }
  }

  /**
   * Generates a context injection prompt for the LLM based on top-performing weights.
   */
  public static getStrategyContext(): string {
    try {
      const db = this.db;
      const weights = db.prepare('SELECT key, weight, sampleSize FROM dfl_weights WHERE sampleSize > 0 ORDER BY weight DESC LIMIT 20').all() as DflWeight[];

      if (weights.length === 0) {
        return '';
      }

      const themes = weights.filter(w => w.key.startsWith('theme:'));
      const hooks = weights.filter(w => w.key.startsWith('hook:'));

      let context = '\n=== DFL (DYNAMIC FEEDBACK LOOP) OPTIMIZATION CONTEXT ===\n';
      context += 'The YouTube algorithm has favored the following content weights based on actual engagement:\n';
      
      if (themes.length > 0) {
        context += 'Top Performing Themes:\n';
        themes.slice(0, 5).forEach(t => {
          context += `  - ${t.key.replace('theme:', '')}: weight=${(t.weight * 100).toFixed(2)}% (samples: ${t.sampleSize})\n`;
        });
      }
      
      if (hooks.length > 0) {
        context += 'Top Performing Hooks:\n';
        hooks.slice(0, 5).forEach(h => {
          context += `  - ${h.key.replace('hook:', '')}: weight=${(h.weight * 100).toFixed(2)}% (samples: ${h.sampleSize})\n`;
        });
      }
      
      context += 'Please bias generated content structures, aesthetics, and pacing toward these high-performing variables.\n';
      context += '========================================================\n';

      return context;
    } catch (error: any) {
      SysLogService.error('[DFL] Failed to retrieve strategy context', { error: error.message });
      return '';
    }
  }
}
