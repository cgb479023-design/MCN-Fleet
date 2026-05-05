import { SysLogService } from './sysLogService';

export class StrategyRouter {
  /**
   * Decides whether to proceed, rewrite, or boost using APV plus retention pressure.
   */
  public static decide(apv: number, retentionRate?: number): 'PROCEED' | 'REWRITE' | 'BOOST' {
    SysLogService.info(
      `[StrategyRouter] Auditing performance signal. APV: ${apv.toFixed(2)} | Retention: ${retentionRate?.toFixed(2) ?? 'n/a'}`
    );

    if (typeof retentionRate === 'number' && retentionRate < 0.42) {
      SysLogService.warn('[StrategyRouter] Retention floor breached. Triggering rewrite.');
      return 'REWRITE';
    }

    if (apv < 1.1) {
      SysLogService.warn('[StrategyRouter] APV below threshold. Triggering rewrite.');
      return 'REWRITE';
    }

    if (apv > 1.5 || (typeof retentionRate === 'number' && retentionRate > 0.68)) {
      SysLogService.info('[StrategyRouter] Boost conditions detected. Escalating distribution.');
      return 'BOOST';
    }

    return 'PROCEED';
  }
}
