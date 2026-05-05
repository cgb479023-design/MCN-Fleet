# MCN Fleet GUI 端到端闭环自动验证方案

## 1. 目标

基于现有 GUI 架构分析文档，本方案用于为 `MCN Fleet` 构建一套可持续运行的、可观测的、可回归的 GUI 端到端自动验证体系，覆盖：

- 根导航切换闭环
- 三大主视图功能闭环
- REST 接口驱动闭环
- WebSocket 实时遥测闭环
- 异常分支与 fallback 闭环
- 核心业务路径 `Golden Ignition` 闭环
- CI 持续回归闭环

方案目标不是只验证“页面能点”，而是验证：

1. 用户操作是否真实触发前端状态变化
2. 前端状态变化是否真实由 API/WS 驱动
3. 成功、失败、降级、恢复路径是否都可自动判定
4. 每次改动后是否能在无人值守环境中自动回归

---

## 2. GUI 实现现状摘要

根据 [gui_architecture_analysis.md](G:\MCN Fleet\docs\gui_architecture_analysis.md) 与当前代码实现，可确认系统具备以下 GUI 结构：

- 根组件 `App.tsx`
- 三个主视图：
  - `IgnitePanel`
  - `FleetDashboard`
  - `PublishPlan`
- 基础通信机制：
  - REST API
  - `useTelemetry` WebSocket 实时日志流
- 关键业务接口：
  - `/api/fleet/status`
  - `/api/fleet/resuscitate`
  - `/api/fleet/add`
  - `/api/ypp/generate`
  - `/api/ypp/plan`
- 关键业务状态：
  - `coreStatus`
  - `loading`
  - `goldenIgnition`
  - `apv`
  - `telemetryLogs`
  - `isConnected`
- 关键特殊路径：
  - `/api/ypp/generate` 失败时前端内建 fallback
  - `APV >= 1.25` 时触发 `Golden Ignition`

这意味着自动验证必须同时覆盖：

- 纯前端交互
- API 契约行为
- UI 与 WebSocket 的时序关系
- 页面异常恢复能力
- 样式/状态驱动的关键视觉反馈

---

## 3. 总体验证策略

采用“四层闭环验证模型”：

### L1. 静态可测性约束层

在不改业务逻辑的前提下，先让 GUI 变得“可稳定验证”：

- 为核心交互节点增加 `data-testid`
- 为关键状态区域增加稳定语义标识
- 为关键视图挂载根级 test id
- 为关键异步状态挂载可观测标识

建议最少补齐以下 test id：

- `nav-ignite`
- `nav-fleet`
- `nav-plan`
- `view-ignite`
- `view-fleet`
- `view-plan`
- `ignite-generate-btn`
- `ignite-resuscitate-btn`
- `ignite-apv-card`
- `ignite-core-status`
- `ignite-preview`
- `ignite-telemetry-log`
- `telemetry-connection-indicator`
- `fleet-channel-grid`
- `fleet-add-channel-btn`
- `fleet-url-input`
- `fleet-niche-input`
- `fleet-lineage-tree`
- `publish-plan-list`
- `publish-plan-item`
- `global-error-banner`

说明：

- 这一步是闭环自动化的地基
- 必须避免脆弱 CSS 选择器
- 选择器优先级遵循 `role > data-testid > text`

### L2. 组件级集成验证层

在浏览器中运行真实页面，但通过 mock REST 与 mock WebSocket 精准驱动状态。

验证目标：

- 页面渲染是否正确
- API 成功/失败后 UI 是否符合预期
- WebSocket 推流后日志区是否更新
- fallback 是否被激活
- 关键按钮禁用/启用状态是否正确

### L3. 业务场景端到端验证层

把单个 UI 动作串成真实业务闭环场景，验证“从用户触发到最终页面结果”。

例如：

1. 用户进入 `Ignite`
2. 页面请求 `/api/fleet/status`
3. 后端返回 `KAREN_AI = dead`
4. 前端显示 `DEAD`
5. 用户点击 `Resuscitate`
6. 页面请求 `/api/fleet/resuscitate`
7. 状态进入 `REBOOTING`
8. 后续状态轮询返回 `ONLINE`
9. UI 恢复可生成状态

### L4. 持续回归与证据归档层

把所有 GUI 验证接入 CI，并输出自动化证据：

- Trace
- Video
- Screenshot
- HAR / network log
- 控制台日志
- WebSocket 事件记录
- 失败用例的 DOM 快照

---

## 4. 推荐技术栈

推荐使用 `Playwright` 作为主执行框架。

原因：

- 原生支持 Chromium/WebKit/Firefox
- 对 SPA、异步渲染、网络 mock、trace 支持成熟
- 可直接拦截 REST
- 可通过 fixture 管理 WebSocket mock
- 自带 UI mode、report、screenshot、video、trace
- 与当前项目中已有 Playwright 使用痕迹一致

建议配套：

- `@playwright/test`
- `MSW` 或 Playwright route mock 进行 REST 拦截
- 轻量本地 WS mock server
- 自定义 `semantic locator wrapper`
- CI: GitHub Actions / 本地 runner / Jenkins 任一均可

---

## 5. 自动验证架构设计

建议新增目录结构：

```text
tests/
  e2e/
    fixtures/
      app.fixture.ts
      api.fixture.ts
      telemetry.fixture.ts
    helpers/
      semanticDom.ts
      awaiters.ts
      assertions.ts
      evidence.ts
      contracts.ts
    mocks/
      fleetStatus.mock.ts
      publishPlan.mock.ts
      yppGenerate.mock.ts
      telemetry.mock.ts
    specs/
      shell.navigation.spec.ts
      ignite.happy-path.spec.ts
      ignite.fallback.spec.ts
      ignite.resuscitate.spec.ts
      fleet.dashboard.spec.ts
      fleet.add-channel.spec.ts
      publish.plan.spec.ts
      telemetry.stream.spec.ts
      cross-view.resilience.spec.ts
    contracts/
      gui.contract.spec.ts
  artifacts/
playwright.config.ts
```

### 5.1 Fixture 分层

`app.fixture.ts`

- 负责启动页面
- 注入基础环境变量
- 统一进入首页

`api.fixture.ts`

- 注册所有 REST route mock
- 支持每个测试按场景覆盖响应

`telemetry.fixture.ts`

- 启动本地 WS mock
- 提供 `pushLog()`、`disconnect()`、`reconnect()`

### 5.2 语义 DOM 包装器

按照仓库技能要求，所有 GUI 自动化操作都应走语义包装器，而不是散落在 spec 里直接写脆弱 locator。

建议封装：

```ts
await dom.clickButton('Ignite');
await dom.clickByTestId('ignite-generate-btn');
await dom.expectVisible('view-ignite');
await dom.expectText('ignite-core-status', 'ONLINE');
await dom.expectCountAtLeast('ignite-telemetry-log', 3);
```

包装器职责：

- 优先 `getByRole`
- 次优 `getByTestId`
- 最后才用稳定文本
- 内置重试
- 失败时自动采集当前 DOM 摘要
- 输出可读错误信息

---

## 6. 用例覆盖矩阵

## 6.1 根导航闭环

用例：`shell.navigation.spec.ts`

覆盖点：

- 默认进入 `ignite`
- 点击 `Fleet` 切到 `fleet`
- 点击 `Plan` 切到 `plan`
- 再切回 `ignite`
- 懒加载 fallback 正常显示并消失

断言：

- 对应视图根容器可见
- 当前导航按钮处于 active 样式/状态
- 非当前视图 DOM 不应作为主视图显示

---

## 6.2 IgnitePanel 核心闭环

### A. 初始渲染与状态拉取

前置 mock：

- `/api/fleet/status` 返回包含 `KAREN_AI`

断言：

- 页面成功渲染
- `coreStatus` 正确显示
- 遥测连接指示器可见
- 日志区存在

### B. Generate 成功标准路径

前置 mock：

- `/api/ypp/generate` 返回成功
- `apv < 1.25`

断言：

- 点击后按钮进入 `PROCESSING`
- 请求确实被发出一次
- 预览内容出现
- APV 卡片出现
- 不进入 `Golden Ignition`

### C. Generate 成功 Golden Ignition 路径

前置 mock：

- `/api/ypp/generate` 返回成功
- `apv >= 1.25`

断言：

- 触发 `goldenIgnition`
- APV 区域样式切换
- 按钮文案切换为 `IGNITION ACTIVE`
- 页面根容器具备 golden 状态类

### D. Generate 失败 fallback 路径

前置 mock：

- `/api/ypp/generate` 返回失败或超时

断言：

- fallback 日志被写入
- 仍生成模拟 response
- 页面仍展示 preview 与 APV
- 自动化必须确认这不是崩溃，而是“受控降级成功”

### E. Resuscitate 路径

前置 mock：

- 初始 `/api/fleet/status` 返回 `dead`
- `/api/fleet/resuscitate` 返回成功
- 后续轮询 `/api/fleet/status` 返回 `ONLINE`

断言：

- 初始显示 `DEAD`
- 点击后进入 `REBOOTING`
- 生成按钮被禁用
- 恢复后状态变为 `ONLINE`
- 生成按钮重新可用

### F. Resuscitate 失败路径

前置 mock：

- `/api/fleet/resuscitate` 返回失败

断言：

- 错误日志出现
- 状态不会错误地进入稳定 `ONLINE`
- 页面仍可继续操作其他非依赖功能

---

## 6.3 FleetDashboard 闭环

### A. 状态列表渲染

前置 mock：

- `/api/fleet/status` 返回多个 channel

断言：

- channel 卡片数量正确
- 关键字段渲染正确
- 连接状态可见

### B. 遥测驱动高亮/病毒命中

前置 WS：

- 推送与特定 channel 相关日志

断言：

- 对应 channel 被标记或高亮
- `viralHits` 相关 UI 变化出现

### C. Add Channel 路径

前置 mock：

- `/api/fleet/add` 成功
- 提交后下一次 `/api/fleet/status` 带回新增 channel

断言：

- 输入 URL 与 niche
- 点击 add 后请求 payload 正确
- 新 channel 出现在列表
- lineage tree 更新

### D. Add Channel 失败路径

前置 mock：

- `/api/fleet/add` 失败

断言：

- loading 结束
- 错误提示可见
- 列表不出现脏数据

---

## 6.4 PublishPlan 闭环

### A. 计划列表成功加载

前置 mock：

- `/api/ypp/plan` 返回多条视频计划

断言：

- 列表渲染正确
- 每个 item 关键字段可见
- 状态标记正确

### B. API 失败时的兜底展示

前置 mock：

- `/api/ypp/plan` 失败

断言：

- mock fallback 数据被展示
- 页面不是空白
- 用户仍能看到任务队列视图

---

## 6.5 WebSocket 遥测闭环

用例：`telemetry.stream.spec.ts`

验证重点：

- 初始连接成功
- 收到日志后列表追加
- 列表最多保留指定条数
- 断开后 UI 显示 disconnected
- 自动重连后恢复 connected

建议断言：

- `isConnected` 对应 UI 变化
- 新日志插入顺序正确
- 包含 `mediaCaption` 的复杂日志可正常渲染
- 断线重连期间页面主流程不崩溃

---

## 6.6 跨视图韧性闭环

用例：`cross-view.resilience.spec.ts`

验证：

- 在 `Ignite` 处理异步请求中切换到 `Fleet`
- 再切到 `Plan`
- 返回 `Ignite`
- 页面状态不乱、无控制台报错、无挂死 UI

这个用例用于捕获：

- 懒加载 race condition
- 组件卸载后异步回写
- 共享 hook 重连抖动
- 导航切换引起的状态污染

---

## 7. 闭环判定标准

每个 GUI 功能都必须满足“4 个闭环条件”才算通过。

### 7.1 触发闭环

用户动作已真实发生：

- click
- input
- navigation
- wait for async completion

### 7.2 通信闭环

动作确实触发了预期通信：

- REST 请求被正确命中
- payload 正确
- WebSocket 消息被真实消费

### 7.3 UI 闭环

通信结果已反映到 UI：

- 文案
- 列表
- 状态标签
- 禁用态
- loading
- 关键 class/state

### 7.4 恢复闭环

失败路径不是“报错结束”，而是：

- 可检测
- 可分类
- 可截图
- 可输出原因
- 页面保持可继续操作

---

## 8. Mock 与契约设计

为了让自动化稳定且长期可维护，必须把“验证 GUI”与“验证后端”解耦，但又不能脱离真实契约。

建议采用“双轨模式”：

### 轨道 A. GUI 回归主轨

完全 mock 后端：

- 稳定
- 快速
- 场景可控
- 适合 PR / nightly

### 轨道 B. GUI 契约校验轨

半真实联调：

- 使用真实 dev backend 或 contract stub
- 核验字段名、数据结构、状态枚举
- 用于发现接口漂移

建议为以下接口建立响应契约样例：

- `fleetStatus.contract.json`
- `yppGenerate.contract.json`
- `publishPlan.contract.json`
- `telemetryLog.contract.json`

每次回归时：

- 先跑 GUI 主轨
- 再跑契约轨
- 若 GUI 通过但契约失败，标记为“接口漂移风险”

---

## 9. 证据链设计

闭环自动验证必须产出证据，而不是只有 pass/fail。

每个失败用例至少归档：

- 截图
- Playwright trace
- 浏览器视频
- 控制台日志
- network request/response 摘要
- WebSocket 事件时间线
- DOM 快照

建议统一输出：

```text
artifacts/
  run-<timestamp>/
    screenshots/
    traces/
    videos/
    console/
    network/
    websocket/
    dom/
    summary.json
```

`summary.json` 建议包含：

- case id
- feature area
- trigger step
- expected
- actual
- first failed assertion
- request timeline
- ws timeline
- screenshot path
- trace path

---

## 10. 失败自愈与诊断策略

考虑到 GUI 自动化的最大问题通常不是“功能错”，而是“异步时序抖动”，建议内建以下自愈策略：

### 10.1 等待策略

禁用固定 sleep，统一使用：

- `expect(locator).toBeVisible()`
- `expect.poll()`
- `waitForResponse()`
- `waitForFunction()`

### 10.2 语义重试

对点击、输入、切换操作支持有限重试：

- 元素可见但不可交互时重试
- 页面发生微小重绘时自动重新定位

### 10.3 失败快照

遇到超时或定位失败时自动记录：

- 当前 URL
- 当前可见按钮文本
- 当前根视图标识
- 当前日志区前 20 条内容
- 当前 API 请求队列

### 10.4 错误分类

自动把失败分为：

- 选择器脆弱
- 接口契约漂移
- WebSocket 未连接
- 视图未渲染
- 状态未收敛
- fallback 失效
- 控制台异常

---

## 11. CI 编排方案

推荐最少三条流水线：

### Pipeline 1. PR 快速回归

执行：

- 导航闭环
- Ignite 核心 happy path
- Fleet 列表渲染
- PublishPlan 加载

目标：

- 5 分钟内反馈

### Pipeline 2. Nightly 全量回归

执行：

- 全部 GUI 场景
- 多浏览器
- 异常路径
- 重连与 fallback
- 契约轨

### Pipeline 3. Release Gate

执行：

- 全量关键路径
- Trace 全开
- 失败阻断发布

---

## 12. 建议的首批实施顺序

### Phase 1. 可测性改造

- 给主导航和关键节点补 `data-testid`
- 给关键状态区域补稳定文本或 aria label
- 抽离统一错误 banner/状态指示器

### Phase 2. 基础设施

- 初始化 Playwright
- 建立 fixture
- 建立 REST mock 与 WS mock
- 建立语义包装器

### Phase 3. 首批关键用例

- `shell.navigation.spec.ts`
- `ignite.happy-path.spec.ts`
- `ignite.fallback.spec.ts`
- `ignite.resuscitate.spec.ts`
- `fleet.dashboard.spec.ts`
- `publish.plan.spec.ts`

### Phase 4. 韧性与契约

- `telemetry.stream.spec.ts`
- `cross-view.resilience.spec.ts`
- `gui.contract.spec.ts`

### Phase 5. CI 接入

- PR smoke
- nightly full
- release gate

---

## 13. 最小可落地验收标准

当以下条件全部满足时，可认为“GUI 闭环自动验证体系已落地”：

1. 三大主视图都有稳定入口和根容器断言
2. 所有关键 REST 接口都有成功与失败场景验证
3. `Golden Ignition` 路径有独立自动化断言
4. `Resuscitate` 从死亡到恢复有完整闭环用例
5. WebSocket 连接、断开、重连都有验证
6. `PublishPlan` 的成功和 fallback 都有验证
7. 所有失败自动生成 trace/screenshot/video
8. CI 可自动运行 smoke + full 两层回归

---

## 14. 针对当前项目的关键实现建议

结合当前实现，最值得优先补强的不是“再多写测试”，而是以下三件事：

### A. 先补 test id 与状态锚点

当前 UI 视觉风格较重，class 变化很多；若直接基于样式写 E2E，后续会非常脆弱。

### B. 把 `/api/ypp/generate` fallback 当成正式验证对象

这不是边缘逻辑，而是当前实现中的真实运行路径。自动化必须同时验证：

- 后端成功路径
- 后端失败但前端 fallback 成功路径

### C. 给 `useTelemetry` 建立可控 WS 测试总线

`IgnitePanel` 与 `FleetDashboard` 都依赖该 hook，它是跨页面稳定性的公共风险点，必须单独做流式闭环验证。

---

## 15. 最终建议

这套 GUI 最适合采用：

- `Playwright + semantic wrapper + REST mock + WS mock + CI artifacts`

其核心思想不是“把页面录一遍”，而是把每个 GUI 功能拆成：

- 用户动作
- 通信行为
- 状态收敛
- 异常恢复

四段式可验证链路。

只有这样，才算真正实现“所有 GUI 功能端到端闭环自动验证”。

---

## 16. 下一步可直接执行的产出

如果继续往下实施，建议下一步直接生成以下内容：

1. `playwright.config.ts`
2. `tests/e2e/fixtures/*`
3. `tests/e2e/helpers/semanticDom.ts`
4. 首批 6 个关键 `spec.ts`
5. GUI 组件的 `data-testid` 改造清单

如果你要，我下一步可以直接继续把这套方案落成“可运行的 Playwright 自动化骨架”，连同测试目录和首批关键用例一起生成。
