# 🦅 Adaptive Resolution Control (ARC) Specification

## 1. 核心逻辑 (The Feedback Loop)

ARC 的目标是通过实时感知 **PSI (Partition Stability Index)** 来动态调整 Leiden 算法的 `resolution` 参数，实现“稳态导航”。

### 1.1 状态转移矩阵 (State Transition Matrix)

| 当前收敛状态 (Verdict) | PSI 水平 | 策略 (Modulation Strategy) | 动作 (Action) |
|---|---|---|---|
| **CONVERGED** | > 0.85 | **稳定强化** | 保持当前 Resolution，记录 Baseline |
| **CONVERGING** | 0.5-0.8 | **平滑引导** | 维持现状，监控速度 $\lambda$ |
| **STALLED** | < 0.5 | **能量注入** | 小幅增加 Resolution (+5-10%) |
| **OSCILLATING** | N/A | **震荡打破** | 引入随机扰动 (Perturbation) 或大幅调整 Resolution |
| **DIVERGING** | < 0.2 | **紧急逃逸** | 回退至上一个稳定的 Partition，重置 Resolution |

## 2. 转换函数 (The Transfer Function)

定义 $\Delta R$ 为 Resolution 的增量：
$$\Delta R = k \cdot (1 - PSI) \cdot \alpha$$

其中：

- $k$：步进系数 (Step Coefficient)。
- $\alpha$：动效因数 (Momentum Factor)，基于连续 $N$ 个 Pass 的 PSI 变化率。

## 3. 扰动机制 (Thermal Perturbation)

当探测到 `OSCILLATING` 时，ARC 将触发一个“热脉搏”：

1. 计算受震荡影响的节点集合。
2. 临时提升 `randomness` 指数。
3. 执行一个“微抖动”循环以跳出局部最优解。

## 4. 实施路径 (Implementation Path)

1. **Telemetry 扩展**：在 `telemetry.ts` 中增加 `AdaptiveController` 类。
2. **Hook 注入**：修改 `index.js` 的主要循环，允许在 `passComplete` 后接收来自 `SwarmMonitor` 的 Resolution 建议。

---
**Status: ARC SPECIFICATION DRAFTED. 🦅**
