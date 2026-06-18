import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

const STATUS_JSON_PATH = path.join(process.cwd(), '.runtime', 'ypp_status.json');
const DASHBOARD_TXT_PATH = path.join(process.cwd(), '.runtime', 'ypp_goal_dashboard.txt');
const WATCHER_SCRIPT = path.join(process.cwd(), 'scripts', 'ypp_watcher.ts');
const SPRINT_PLAN_PATH = path.join(process.cwd(), '.runtime', 'karen_ai_201h_ypp_sprint.md');

let consecutiveErrors = 0;

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function logDashboard(message: string) {
  const stamp = new Date().toLocaleString();
  const logLine = `[${stamp}] ${message}`;
  console.log(logLine);

  try {
    fs.appendFileSync(DASHBOARD_TXT_PATH, logLine + '\n', 'utf-8');
  } catch {}
}

function runWatcherSync() {
  logDashboard(`🔍 Triggering YPP Watcher Studio scraper...`);
  try {
    execSync(`npx tsx "${WATCHER_SCRIPT}"`, { stdio: 'inherit' });
    consecutiveErrors = 0;
    logDashboard(`✅ YPP Watcher completed metrics retrieval.`);
    return true;
  } catch (err: any) {
    logDashboard(`❌ YPP Watcher failed: ${err.message}`);
    consecutiveErrors++;
    return false;
  }
}

function checkYppTarget(): boolean {
  if (!fs.existsSync(STATUS_JSON_PATH)) {
    return false;
  }

  try {
    const status = JSON.parse(fs.readFileSync(STATUS_JSON_PATH, 'utf-8'));
    logDashboard(`📊 YPP Progress | Subs: ${status.subscribers}/500 | Hours: ${status.watchHours}/3000 | Hours Remaining: ${status.hoursRemaining}`);

    if (status.readyForYpp) {
      logDashboard(`🎉 TARGET REACHED: Channel qualifies for YouTube Partner Program!`);
      return true;
    }
  } catch (err: any) {
    logDashboard(`⚠️ Failed to read status JSON: ${err.message}`);
  }
  return false;
}

function logRealTrafficActionPlan() {
  logDashboard(`✅ Real traffic / analytics verification mode enabled.`);
  logDashboard(`📌 No automated viewing, viewer bots, proxy rotation, watch loops, or multi-account engagement will be started.`);
  logDashboard(`📄 Sprint plan: ${SPRINT_PLAN_PATH}`);
  logDashboard(`🎬 Next action: run a 3-hour KAREN_AI live stream and route Shorts/community posts to the live stream or marathon playlist.`);
  logDashboard(`📊 Verification: refresh YouTube Studio YPP progress every 6 hours and record valid public watch-hour movement only.`);
}

async function loop() {
  const once = hasFlag('once');

  logDashboard(`================== KAREN_AI YPP GOAL CONTROLLER INITIALIZED ==================`);

  fs.writeFileSync(DASHBOARD_TXT_PATH, '', 'utf-8');

  const watcherOk = runWatcherSync();
  if (watcherOk && checkYppTarget()) {
    logDashboard('🏁 Exit condition met immediately. Goal complete.');
    process.exit(0);
  }

  if (!watcherOk) {
    logDashboard('⚠️ Current YPP metrics were not refreshed. Do not treat existing ypp_status.json values as current.');
  }

  logRealTrafficActionPlan();

  if (once) {
    logDashboard('🏁 Once mode complete. No long-running monitor started.');
    process.exit(consecutiveErrors > 0 ? 1 : 0);
  }

  const INTERVAL_MS = 6 * 60 * 60 * 1000;
  setInterval(() => {
    const watcherOk = runWatcherSync();
    if (watcherOk && checkYppTarget()) {
      logDashboard('🏁 Exit condition met. Real-traffic monitoring complete.');
      process.exit(0);
    }

    if (!watcherOk) {
      logDashboard('⚠️ Current YPP metrics were not refreshed. Manual Studio verification required.');
    }

    if (consecutiveErrors >= 3) {
      logDashboard('⚠️ Watcher has failed 3 times. Manual Studio verification required before continuing.');
    }
  }, INTERVAL_MS);
}

loop().catch(err => {
  logDashboard(`❌ Goal controller panic: ${err.message}`);
  process.exit(1);
});
