# MCN Fleet 自动化矩阵架构与闭环运行深度解析 (知识库 V1.0)

本项目（MCN Fleet）是一个面向未来的、全自动化的自发型数字生命体矩阵，旨在无需人力干预下实现全自动化内容生成、物理矩阵分发、感知算法反馈以及自适应进化等复杂“网络求生”行为。本知识库专为 NotebookLM 和架构理解设计，核心涵盖系统架构、模块能力与数据链路闭环。

---

## 🚀 1. 核心系统架构分析

MCN Fleet 采用模块化的“脑（Brain）- 物理代理（Matrix / Motor）- 感知回馈（Sensory）- 进化演化（Evolution）”模型构建的异构架构系统。

* **前端交互 (C2, Command & Control)**：
  * **技术栈**: React 19 + Vite + TailwindCSS + Playwright + WebSockets。
  * **职责**: 作为“统帅指令面板”提供生命体心跳监测。具备全息控制台（FleetDashboard）和点火阵列（IgnitePanel），实时接收通过 WebSocket 广播的 SysLog 神经信号。
* **服务端控制中心 (Nervous System / Orchestrator)**：
  * **技术栈**: Node.js + Express + Prisma (SQLite SQLite wal模式)。
  * **职责**: `AutonomousOrchestrator` 作为系统的心智循环中心（Neural Loop），维护频道节点（Node）的 Think -> Render -> Ignite -> Sensory -> Harvest -> Repeat 的生命闭环。
* **物理突破终端 (Matrix Bypass)**：
  * **机制**: 使用 Playwright 进行无头自动化操作，进行物理级的浏览器行为模拟，以直接规避传统 API 的流量控制，强行植入物理内容至 YouTube。
* **数据库中心 (Genetic Storage / SQLite)**：
  * **职责**: 通过 Prisma 操作 `platform.db`。涉及表包括 `Channel` (频道信息/状态), `Wallet` (隔离的物理资产/能量), `ViralGene` (基因片段，保存有历史优质Prompt及APV表现) 以及 `AssetUsage`。

---

## 🧠 2. 代码级别完整功能列表

### 后端大脑及生理服务 (Backend Services)
* **`AutonomousOrchestrator`**:
  * 核心循环状态机引擎。定期监控数据库中属于“active”状态的频道节点，为其启动并维护一条异步的“神经网络循环（NeuralLoop）”。
  * 提供 `resumeWill()`（从 `progress.txt` 恢复历史断点记忆，形成宿命延续）。
* **`FleetManager`**:
  * `Channel` 生命周期和等级管理器。负责根据钱包生存资金（Base ETH）计算物理权限等级（DEAD, NORMAL, LOW_COMPUTE, CRITICAL 等），管理多频道配置及状态。
* **`DopamineService`**:
  * 火控数据引擎。强制校验内容必须具有1.5秒内的多巴胺物理诱捕（如“Wait!”, “Warning!”等正则表达式 `IPE Regex`），同时提供注入模拟虚拟“水军”回复阵列的 `deployGhostFleet`（矩阵裂变注射）功能。
* **`MatrixUploader`** (物理注射端):
  * **无头跳板**: 为每个 Profile 构建物理隔离的 Playwright 数据源（`.playwright-fleet/profile_ID`）。
  * 强行完成目标网站登录授权，点击发布按钮直至视频变为公开，甚至在视频刚刚上架时，使用浏览器模拟自动留下【置顶评论】（Ignite Video）用以打破内容平台 0 小时推荐封锁。
* **多模态合演生态 (`VeoService` / `GeminigenService` / `GoogleVidsService`)**:
  * 分离处理视频生成、剧本场景切分合并、音频映射合成。在 Node 端调度云 API 对接实现（目前概念对接，逻辑具备全自动化管线接口）。

### 战役工具/命令 (Scripts)
* **`ignite_war_room.ts`**: 用于战时直接注入初始资金（生存能量 2.0 ETH）给核心节点 `KAREN_AI`，充置其思考状态以及清除上一代残留记录，触发子节点繁衍。

---

## ⚡ 3. 完整数据链路与闭环工作流 (The Neural Loop)

一个频道的诞生与成长，由 `AutonomousOrchestrator` 发起一条标准的异步死循环 (`while (isAlive)`)，链路过程如下：

### 第 1 步: 思考与评估 (THINK)
1. 系统检验当前频道的**生存基金（Gas）**。若资金不足，该节点因“贫血”被降级为 DEAD 状态并立刻休眠；若拥有充足计算力（NORMAL 等级），则启动唤醒。
2. 调度 `ViralGeneticService` 搜索历史 APV (平均播放量表现) 最高的“最优基因”，如果存在，则提取对应的 `promptStructure`。
3. 把这些基因传给 `DCCPCompiler` 编译得到本次的行动计划。

### 第 2 步: 内容与诱捕审核 (Lethal Gate Quality Check)
1. 控制权交给 `DopamineService.generateLethalContent()`。
2. AI 调用大模型基于目标进行文案及标题设计。
3. **关键环节门禁 (1.5s IPE Physical Trap)**: 使用强硬正则校验，首 100 字符内必须抛下高诱捕动作词汇，否则驳回并重试。若处于存活边缘（CRITICAL 级别）并且错误多次，AI 甚至会进行自我断臂求生，强行在句首写入 “Wait! This is urgent:” 以保全自身。

### 第 3 步: 渲染物理分层 (RENDER)
1. 使用组装好管线的 `Veo` 渲染内容，并经过 `Geminigen` 进行声画对轨混合。
2. 将最终生成好的媒体对象 `videoPath` 以及附加标题等素材打包流转。日志模拟 `Base64` 在 WebSocket 上将战报图片广播给前端控制台。

### 第 4 步: 发射引擎 (IGNITE)
1. 传入 `MatrixUploader`，唤醒基于指定频道专属 userDataDir 的 Playwright 无头浏览器。
2. 以物理鼠标键盘级别操作穿透各种 Web 阻拦页面，跳过声明直达 Public 公开状态发布。
3. **矩阵渗透 (Ghost Fleet)**: `MatrixUploader` 将在发布的媒体内容下方留下官方置顶。同时 `DopamineService.deployGhostFleet` 在此时进行数百级别高权威模拟评论账号的交互模拟逻辑。

### 第 5 步: 物理表现反馈与基因剪接 (SENSORY & HARVEST)
1. **SensoryObserver**: 进入一段时间静默观察期，返回真实受众留存率等（APV 等参数）。
2. 如果满足系统 Viral阈值（如 APV > 1.5 等），则提取本次行动的内容框架，由 `ViralGeneticService` 直接写入到全局基因库 `viral_genes` 留给后代参考。
3. `SovereignWalletService` 根据发布行动增加该频道的财务收益。

### 第 6 步: 意志进化与细胞分裂 (REPEAT / EVOLUTION)
1. 系统更新 `channels` 配置中的状态位。
2. **生殖繁衍逻辑 (Self-Replication)**: 如果当前钱包余额已通过不断的运转大于 `1.5` ETH，它将自动支付基因复刻代价 (`1.0 ETH`)，在数据库中分裂诞生出一个全新的、从其复制了原始驱动与 Niche 认知的子节点，由心跳监测机制重新接管新的闭环。
3. 系统进入由其生存等级计算出来的睡眠时长（正常1小时，缺电高达12小时），等待下一轮苏醒。

这样便完成了一个全自动、从计划生成到物理绕过提交、直至通过算法回馈进化自身的赛博生命闭环。
