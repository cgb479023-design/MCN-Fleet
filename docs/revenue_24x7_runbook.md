# 24x7 Revenue System Runbook

## Goal

Operate MCN Fleet as a compliant, real-traffic revenue system that can continuously monitor readiness, publish only through authorized YouTube Studio sessions, and use analytics feedback for content iteration.

This runbook does not authorize fake views, watch loops, viewer bots, proxy rotation for artificial traffic, multi-account engagement, or ghost comments.

## Current Safe Entry Points

- `npm run revenue:verify`: one-shot readiness gate for 24x7 operation.
- `npm run revenue:watchdog`: long-running watchdog that repeats readiness gates every 6 hours.
- `npm run browser:verify`: fast local browser runtime check.
- `npm run queue:verify`: one-shot queue health check (backlog + expired leases).
- `npm run ready:verify`: one-shot readiness check (DB + tokens + profiles + queue snapshot).
- `npm run ypp:verify`: one-shot YPP Studio analytics scrape plus real-traffic action plan.
- `npm run ypp:monitor`: long-running YPP analytics monitor.

## Watchdog Gates

`npm run revenue:verify` runs these gates:

1. `npm run browser:verify`: verifies a Playwright Chromium, Chrome, or Edge executable exists.
2. `npm run queue:verify`: verifies active publish backlog is within threshold and expired lease count is 0.
3. `npm run ready:verify`: verifies readiness prerequisites (DB + auth tokens + profile dirs + queue diagnostics).
2. `npm run test:e2e:preflight`: verifies AskStudio and KAREN_AI strict-real YouTube Studio authorization.
3. `npm run test:e2e:growth-compliance`: verifies fake engagement paths remain blocked.
4. `npm run ypp:verify`: refreshes YPP analytics and records the real traffic action plan.

The system is not ready for unattended operation unless every gate passes.

## Runtime Artifacts

- `.runtime/revenue-watchdog/latest.json`: machine-readable latest watchdog report.
- `.runtime/revenue-watchdog/latest.md`: operator-readable latest watchdog report.
- `.runtime/revenue-watchdog/*.log`: per-gate command evidence.
- `.runtime/ypp_goal_dashboard.txt`: latest YPP analytics/control-plane log.

## Hard Stop Rules

Stop unattended operation if any of these are true:

- Playwright browser executable is missing.
- Queue health gate fails (expired leases or backlog threshold exceeded).
- AskStudio or KAREN_AI is not authorized in YouTube Studio.
- YPP analytics cannot refresh.
- Growth compliance gate fails.
- YouTube Studio shows invalid traffic, copyright, policy, or upload warnings.
- Upload/publish verification cannot prove real public publication.

## Browser Dependency Recovery

Preferred recovery:

```cmd
npx playwright install chromium
npm run revenue:verify
```

If Playwright download hosts are blocked, install Chrome or Edge manually and run:

```cmd
set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=C:\Path\To\chrome.exe
npm run revenue:verify
```

## 24x7 Promotion Workflow

Use only real traffic generation:

1. Publish real long-form or Shorts content.
2. Run real live streams for watch-hour accumulation.
3. Route Shorts, community posts, pinned owner comments, and playlists to one live stream or marathon playlist.
4. Refresh YPP analytics every 6 hours.
5. Feed real retention, click-through, watch-hours, and publish outcomes into the next content plan.

## Not Yet Autonomous

The current implementation is a safe 24x7 readiness and analytics watchdog. It is not a fully unattended revenue machine until strict-real auth, browser runtime, real publish verification, and operator alerting all pass continuously.
