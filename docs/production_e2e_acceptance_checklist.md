# MCN Fleet 端到端闭环验收清单（Production E2E）

本文档定义“真实端到端闭环（E2E Closed Loop）”的可核对验收标准，覆盖：状态机、关键接口、运行依赖、失败收敛与人工介入边界。

## 1. 术语与边界

- **Liveness**：进程活着（不代表可用）。
- **Readiness**：依赖齐备、可实际执行业务闭环。
- **Strict-Real E2E**：使用真实 Playwright 浏览器与真实 YouTube Studio，会受登录态与 UI 变化影响。
- **Mock E2E**：不依赖真实 YouTube 登录态，验证系统内部闭环与前后端交互链路。

## 2. Manifest 状态机验收

以数据库 `manifests` 为唯一事实源，状态迁移必须可在 DB 中观测且可回放。

### 2.1 主干状态（必须可达）

- [ ] `PLANNED`
- [ ] `GENERATING`
- [ ] `GENERATED_ASSET`
- [ ] `UPLOADING_DOM`
- [ ] `SCHEDULED` 或 `PUBLISH_VERIFYING`
- [ ] `PUBLISHED`
- [ ] `LEARNING`

### 2.2 失败/分支状态（必须可识别且可收敛）

- [ ] `GENERATION_FAILED`（可重试或可转人工）
- [ ] `GDOWNLOAD_REQUIRED`（需要外部动作后可继续）
- [ ] `UPLOAD_FAILED`（可重试或可转人工）
- [ ] `PUBLISH_VERIFYING` 悬挂（可继续验证或超时收敛）

### 2.3 一致性约束（必须满足）

- [ ] 所有状态迁移都写入 DB（不依赖仅内存状态）。
- [ ] 同一 manifest 在同一阶段只允许被一个 worker 抢占（租约原子化）。
- [ ] 状态迁移失败时，必须产生可诊断的错误分类字段（例如 `errorCategory`、`lastError`、`nextRetryAt`）。

## 3. 端到端闭环验收（业务链路）

### 3.1 计划生成（入口）

- [ ] 前端可触发计划生成并得到 manifest 记录写入（IgnitePanel → `/api/ypp/generate`）。
- [ ] `GET /api/ypp/plan` 返回数组，且每个条目包含可用于 7 阶段展示的字段（至少包含 `status` 及错误字段）。

### 3.2 生成闭环（PLANNED → GENERATED_ASSET）

- [ ] RalphLoop 周期性推进 `PLANNED` → `GENERATING`（写入生成租约）。
- [ ] 生成成功：推进到 `GENERATED_ASSET` 并写入必要的 asset 字段。
- [ ] 生成失败：进入 `GENERATION_FAILED` 或 `GDOWNLOAD_REQUIRED`，并写入可诊断错误信息。

### 3.3 上传/发布闭环（GENERATED_ASSET → PUBLISHED）

- [ ] 上传开始：推进到 `UPLOADING_DOM` 并写入上传租约。
- [ ] 上传完成：推进到 `SCHEDULED` 或 `PUBLISH_VERIFYING`。
- [ ] 最终发布确认：推进到 `PUBLISHED` 并写入可核对的发布标识（例如 videoId / url）。
- [ ] 外部故障时不发生级联：上传链路具备熔断保护（OPEN 时快速失败并回写 DB）。

### 3.4 评论点火与学习闭环（PUBLISHED → LEARNING）

- [ ] 发布后可触发评论/置顶策略（如启用）。
- [ ] 发布后可进入 `LEARNING`，即使初期反馈为空也应可持续重试或延迟学习。

## 4. 运行依赖验收（Readiness）

### 4.1 配置与密钥

- [ ] 最小运行配置齐备：`YOUTUBE_ACCESS_TOKEN` 等关键环境变量已设置（以项目 README/报告为准）。
- [ ] 生产环境启用最小鉴权门禁（dashboard/API 需 token 或反向代理鉴权）。

### 4.2 Playwright/浏览器态（Strict-Real 特有）

- [ ] `.playwright-fleet/` 目录存在且目标 profile 可用。
- [ ] YouTube Studio 已人工登录完成（系统不会自动化登录）。

## 5. 失败收敛与人工介入

- [ ] 任一阶段失败后条目可在 PublishPlan UI 中可见。
- [ ] 支持最小人工修复路径（repair-metadata / retry / feedback 等 action），且动作是幂等或具备防重复机制。
- [ ] 重启后可恢复：过期租约可回收并继续推进，不出现无限卡死。

## 6. 证明材料（执行输出要求）

- [ ] 单元/集成测试在 CI 默认执行并通过。
- [ ] Mock E2E 默认执行并通过（不依赖 YouTube 登录态）。
- [ ] Strict-Real E2E 可在具备登录态的环境下按需执行并通过。

