import { SysLogService } from './sysLogService';

export class StrategyRouter {
  /**
   * 意志决策：基于预估 APV 决定后续动作
   */
  public static decide(apv: number): 'PROCEED' | 'REWRITE' | 'BOOST' {
    SysLogService.info(`[StrategyRouter] 正在审计意志质量... APV: ${apv.toFixed(2)}`);

    if (apv < 1.1) {
      SysLogService.warn(`[StrategyRouter] 质量未达标 (APV < 1.1)。强制触发‘意志重写’逻辑。`);
      return 'REWRITE';
    }

    if (apv > 1.5) {
      SysLogService.info(`[StrategyRouter] ！！检测到爆款基因 (APV > 1.5)！！ 触发‘黄金分发’模式。`);
      return 'BOOST';
    }

    return 'PROCEED';
  }
}
