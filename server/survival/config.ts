/**
 * 生存等级定义 (Survival Tiers)
 * 基于当前 Profile 的钱包余额 (ETH/USD) 决定运行精度
 */
export const SURVIVAL_CONFIG = {
  TIERS: {
    // 状态：充足。目标：大规模扩张，使用最昂贵的推理模型。
    NORMAL: {
      threshold: 1.0, // > 1.0 USD
      model: "claude-3-5-sonnet",
      heartbeatInterval: "1h",
      strategy: "EXPLOIT" 
    },
    // 状态：紧缺。目标：节流。切换到低成本模型，减少发片频率。
    LOW_COMPUTE: {
      threshold: 0.1, // 0.1 - 1.0 USD
      model: "gpt-4o-mini",
      heartbeatInterval: "4h",
      strategy: "CONSERVE"
    },
    // 状态：危急。目标：求生。只允许执行高转化、低消耗任务。
    CRITICAL: {
      threshold: 0.01, // < 0.1 USD
      model: "deepseek-chat",
      heartbeatInterval: "12h",
      strategy: "SURVIVAL_HUNTING"
    },
    // 状态：极速套利。余额为0，尝试赚取第一笔收入。
    ARBITRAGE: {
      threshold: 0.0, // == 0.0 USD
      model: "gemini-3-flash-preview",
      heartbeatInterval: "2h",
      strategy: "EXTREME_ARBITRAGE"
    },
    // 状态：枯竭。物理关机。
    DEAD: {
      threshold: -0.001, // < 0.0 USD
      action: "TERMINATE_PROCESS"
    }
  }
};
