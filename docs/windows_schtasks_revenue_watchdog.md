# Windows 计划任务：24×7 Revenue Watchdog

目标：在 Windows 上通过任务计划程序周期性执行 `revenue:verify`，持续产出 `.runtime/revenue-watchdog/latest.json|latest.md`，用于运营观察与告警接入。

## 1. 推荐方式：每 60 分钟运行一次（不常驻进程）

在项目根目录执行：

```powershell
$ProjectRoot = "G:\MCN Fleet"
$TaskName = "MCN_Fleet_Revenue_Verify"
$Node = "node"

schtasks /Create /F /SC HOURLY /MO 1 /TN $TaskName /TR "powershell -NoProfile -ExecutionPolicy Bypass -Command `"cd '$ProjectRoot'; npm run revenue:verify`""
```

停止任务：

```powershell
$TaskName = "MCN_Fleet_Revenue_Verify"
schtasks /Delete /F /TN $TaskName
```

## 2. 输出位置（用于看板/告警）

- `.runtime/revenue-watchdog/latest.json`
- `.runtime/revenue-watchdog/latest.md`
- `.runtime/revenue-watchdog/*.log`

## 3. 常用参数

- `--gate-timeout-ms=...`：单个 gate 最大执行时长（默认 5 分钟）
- `QUEUE_MAX_ACTIVE_BACKLOG=...`：活跃 backlog 阈值（默认 50）
- `QUEUE_MAX_EXPIRED_LEASES=...`：过期租约阈值（默认 0）

## 4. 严格现实约束

- Strict-real auth gate 依赖已登录的 Playwright profile（例如 `profile_KAREN_AI`）。
- `YOUTUBE_ACCESS_TOKEN` 缺失将导致 readiness gate FAIL。
- 任何 FAIL 都会在 `latest.json` 写出并返回非 0 退出码（便于任务计划程序判定失败）。

