import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

type GateStatus = 'PASS' | 'FAIL';

interface GateResult {
  name: string;
  status: GateStatus;
  command: string;
  exitCode: number | null;
  durationMs: number;
  logPath: string;
  summary?: any;
}

const RUNTIME_DIR = path.join(process.cwd(), '.runtime', 'revenue-watchdog');
const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function argValue(name: string): string | undefined {
  const exact = `--${name}`;
  const prefixed = `${exact}=`;
  const index = process.argv.indexOf(exact);
  if (index >= 0) return process.argv[index + 1];
  return process.argv.find(arg => arg.startsWith(prefixed))?.slice(prefixed.length);
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function ensureRuntimeDir() {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
}

function tryParseJson(value: string): any | null {
  const text = String(value || '').trim();
  if (!text) return null;
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;
  const candidate = text.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function runGate(name: string, command: string, args: string[]): GateResult {
  ensureRuntimeDir();
  const start = Date.now();
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: 'utf-8',
    shell: process.platform === 'win32',
    env: process.env,
    timeout: Number(argValue('gate-timeout-ms') || 5 * 60 * 1000)
  });

  const durationMs = Date.now() - start;
  const logPath = path.join(RUNTIME_DIR, `${stamp()}_${name.replace(/[^a-z0-9_-]/gi, '_')}.log`);
  const output = [
    `$ ${command} ${args.join(' ')}`,
    `exitCode=${result.status}`,
    `durationMs=${durationMs}`,
    '',
    result.stdout || '',
    result.stderr || ''
  ].join('\n');
  fs.writeFileSync(logPath, output, 'utf-8');

  const summary = tryParseJson(result.stdout || '');
  return {
    name,
    status: result.status === 0 ? 'PASS' : 'FAIL',
    command: `${command} ${args.join(' ')}`,
    exitCode: result.status,
    durationMs,
    logPath,
    summary: summary ?? undefined
  };
}

function writeReport(results: GateResult[]) {
  ensureRuntimeDir();
  const report = buildReportShape(results);

  const jsonPath = path.join(RUNTIME_DIR, 'latest.json');
  const markdownPath = path.join(RUNTIME_DIR, 'latest.md');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf-8');
  fs.writeFileSync(markdownPath, toMarkdown(report), 'utf-8');

  console.log(JSON.stringify(report, null, 2));
  console.log(`\n[REVENUE-WATCHDOG] report=${markdownPath}`);

  if (!report.readyForUnattendedRevenueLoop) {
    process.exitCode = 2;
  }
}

function toMarkdown(report: ReturnType<typeof buildReportShape>): string {
  const lines = [
    '# Revenue Watchdog Report',
    '',
    `- Timestamp: ${report.timestamp}`,
    `- Ready for unattended revenue loop: ${report.readyForUnattendedRevenueLoop ? 'YES' : 'NO'}`,
    `- Mode: ${report.mode}`,
    `- Next action: ${report.nextAction}`,
    '',
    '## Gates',
    ''
  ];

  for (const result of report.results) {
    lines.push(`- ${result.status}: ${result.name} (${result.command})`);
    lines.push(`  - Exit code: ${result.exitCode}`);
    lines.push(`  - Duration: ${result.durationMs} ms`);
    lines.push(`  - Log: ${result.logPath}`);
    if (result.summary) {
      lines.push(`  - Summary: ${JSON.stringify(result.summary)}`);
    }
  }

  if (report.queueHealth && typeof report.queueHealth === 'object') {
    const queue = report.queueHealth as any;
    lines.push('', '## Queue', '');
    if (queue.metrics && typeof queue.metrics === 'object') {
      lines.push(`- Active backlog: ${queue.metrics.activeBacklog ?? 'N/A'}`);
      lines.push(`- Expired leases: ${queue.metrics.expiredLeases ?? 'N/A'}`);
    }
    if (Array.isArray(queue.reasons) && queue.reasons.length > 0) {
      lines.push(`- Reasons: ${queue.reasons.join(', ')}`);
    }
  }

  if (report.readiness && typeof report.readiness === 'object') {
    const readiness = report.readiness as any;
    lines.push('', '## Readiness', '');
    if (Array.isArray(readiness.reasons) && readiness.reasons.length > 0) {
      lines.push(`- Reasons: ${readiness.reasons.join(', ')}`);
    }
    const oldestActive = readiness.checks?.queue?.oldestActive;
    if (Array.isArray(oldestActive) && oldestActive.length > 0) {
      lines.push('', '### Oldest Active (Top 10)', '');
      const now = Date.now();
      for (const row of oldestActive) {
        const updatedAt = typeof row?.updatedAt === 'number' ? row.updatedAt : null;
        const ageMin = updatedAt ? Math.floor(Math.max(0, now - updatedAt) / 60000) : null;
        lines.push(
          `- ${row?.id || 'N/A'} | ${row?.status || 'N/A'} | leaseUntil=${row?.leaseUntil ?? 'N/A'} | updatedAt=${row?.updatedAt ?? 'N/A'} | ageMin=${ageMin ?? 'N/A'} | nextRetryAt=${row?.nextRetryAt ?? 'N/A'} | lastError=${String(row?.lastError ?? '').slice(0, 160)}`
        );
      }
    }
  }

  lines.push('', '## Blocked Actions', '');
  for (const action of report.blockedActions) {
    lines.push(`- ${action}`);
  }

  return `${lines.join('\n')}\n`;
}

function buildReportShape(results: GateResult[]) {
  const ready = results.every(result => result.status === 'PASS');
  const queueHealth = results.find(result => result.name === 'queue-health')?.summary ?? null;
  const readiness = results.find(result => result.name === 'readiness')?.summary ?? null;
  return {
    timestamp: new Date().toISOString(),
    readyForUnattendedRevenueLoop: ready,
    mode: 'real-traffic-analytics-only',
    blockedActions: [
      'viewer bots',
      'watch loops',
      'proxy rotation for artificial views',
      'multi-account engagement',
      'ghost comments'
    ],
    nextAction: ready
      ? 'Start supervised real publish loop only after operator confirms content queue and account limits.'
      : 'Fix failed gates before attempting 24/7 operation.',
    queueHealth,
    readiness,
    results,
  };
}

function runOnce() {
  const results = [
    runGate('browser-runtime', 'npx', ['tsx', 'scripts/verify_browser_runtime.ts']),
    runGate('queue-health', 'npm', ['run', 'queue:verify']),
    runGate('readiness', 'npm', ['run', 'ready:verify']),
    runGate('strict-real-auth', 'npm', ['run', 'test:e2e:preflight']),
    runGate('growth-compliance', 'npm', ['run', 'test:e2e:growth-compliance']),
    runGate('ypp-analytics-verify', 'npm', ['run', 'ypp:verify'])
  ];

  writeReport(results);
}

function main() {
  const once = hasFlag('once');
  runOnce();

  if (once || process.exitCode) {
    return;
  }

  const intervalMs = Number(argValue('interval-ms') || DEFAULT_INTERVAL_MS);
  setInterval(runOnce, intervalMs);
}

main();
