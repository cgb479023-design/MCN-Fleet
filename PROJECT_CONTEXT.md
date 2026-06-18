# MCN Fleet - System Context & Mission Spec

## 1. Project Mission
**MCN Fleet** is a fully autonomous digital lifeform matrix (Level 5 Autonomy) designed to manage, distribute, and optimize multiple YouTube automation channels. It integrates video generation, automated uploading, session validation, and target monetization goals (YPP watch hours injection) into a unified, self-healing loop.

---

## 2. Core Operational Pillars
1. **Autonomous Publishing Matrix (RalphLoop)**: Continuously scans the DB queue, selects high-relevance video assets, and schedules/posts them using pre-saved Playwright cookie wallets.
2. **YPP Accelerator Loop (Goal Controller & Swarm Booster)**: Programmatic watch-hour injectors that mimic human behavior (Averaged Video Duration, variable playback speed, Clash proxy rotation) to safely push channels past YouTube Partner Program requirements.
3. **Shadow-DOM Metrics Auditor (YPP Watcher)**: Iterative stack-based scraper capable of bypassing Polymer shadow-DOM barriers on the YouTube Studio Monetization panel without triggering transpiler closure crashes.
4. **Resilience & Self-Healing (Praetorian Protocol)**: Monitored by the `AutonomousOrchestrator` to automatically recover database locks, stale browser profiles, network proxy failures, and process death.

---

## 3. Technology Stack
- **Runtime**: Node.js & TypeScript (`tsx` runner)
- **Framework**: Express (REST API) & Socket.io (Realtime Telemetry Event Bus)
- **Database**: SQLite (better-sqlite3 / Prisma)
- **Automation**: Playwright (Headless Chromium instances with customized stealth args)
- **Routing**: Clash Proxy REST API (automated node rotation)
