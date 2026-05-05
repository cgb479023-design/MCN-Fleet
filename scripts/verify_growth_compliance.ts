import fs from 'node:fs';
import path from 'node:path';
import { GhostCommenter } from '../server/services/ghostCommenter';
import { DopamineService } from '../server/services/dopamineService';

interface CheckResult {
  key: string;
  status: 'PASS' | 'FAIL';
  message: string;
}

const disabledScripts = [
  'scripts/ghostfleet_attack.ts',
  'scripts/batch_login.ts',
  'scripts/login_ghost_profiles.ts',
  'scripts/auto_login.ts',
  'scripts/fix_and_ignite.ts',
  'scripts/ignite_and_observe.ts',
  'scripts/final_manifest.ts',
];

function result(key: string, status: 'PASS' | 'FAIL', message: string): CheckResult {
  return { key, status, message };
}

function checkPackageScripts(): CheckResult {
  const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  const scripts = packageJson.scripts || {};
  if (Object.prototype.hasOwnProperty.call(scripts, 'login:ghost')) {
    return result('package_scripts', 'FAIL', 'package.json still exposes login:ghost.');
  }
  return result('package_scripts', 'PASS', 'No login:ghost npm script is exposed.');
}

function checkNoGhostUploadOptIn(): CheckResult {
  const files = [
    'package.json',
    '.env',
    '.env.example',
    '.env.strict-real',
    'scripts/e2e-full.ps1',
    'scripts/e2e_full_pipeline.ts',
  ];
  const offenders = files.filter((file) => {
    const absolutePath = path.join(process.cwd(), file);
    if (!fs.existsSync(absolutePath)) return false;
    const content = fs.readFileSync(absolutePath, 'utf8');
    return /E2E_ALLOW_GHOST_UPLOAD\s*=\s*["']true["']/.test(content)
      || /E2E_ALLOW_GHOST_UPLOAD=true/.test(content);
  });

  if (offenders.length > 0) {
    return result('ghost_upload_opt_in', 'FAIL', `Ghost upload opt-in remains in: ${offenders.join(', ')}`);
  }

  return result('ghost_upload_opt_in', 'PASS', 'No E2E ghost upload opt-in remains in runnable scripts or env defaults.');
}

function checkNoUnsafeFallbackDefaults(): CheckResult {
  const files = ['.env', '.env.example', '.env.strict-real'];
  const unsafePatterns = [
    /E2E_ALLOW_SYNTHETIC_VIDEO\s*=\s*["']?true["']?/,
    /E2E_FORCE_PLAN_FALLBACK\s*=\s*["']?true["']?/,
    /E2E_DISABLE_GHOST_COMMENTS\s*=\s*["']?false["']?/,
  ];
  const offenders = files.filter((file) => {
    const absolutePath = path.join(process.cwd(), file);
    if (!fs.existsSync(absolutePath)) return false;
    const content = fs.readFileSync(absolutePath, 'utf8');
    return unsafePatterns.some((pattern) => pattern.test(content));
  });

  if (offenders.length > 0) {
    return result('fallback_defaults', 'FAIL', `Unsafe fallback defaults remain in: ${offenders.join(', ')}`);
  }

  return result('fallback_defaults', 'PASS', 'Strict-real env defaults disable synthetic, forced fallback, and secondary comments.');
}

function checkDisabledScript(scriptPath: string): CheckResult {
  const absolutePath = path.join(process.cwd(), scriptPath);
  if (!fs.existsSync(absolutePath)) {
    return result(scriptPath, 'FAIL', 'Script is missing; expected an explicit hard-refusal entrypoint.');
  }

  const content = fs.readFileSync(absolutePath, 'utf8');
  const hasGrowthComplianceMessage = content.includes('[GrowthCompliance]');
  const hasHardExit = /process\.exit\(2\)/.test(content);
  const hasBrowserAutomationImport = /from ['"]playwright['"]|require\(['"]playwright['"]\)/.test(content);

  if (hasGrowthComplianceMessage && hasHardExit && !hasBrowserAutomationImport) {
    return result(scriptPath, 'PASS', 'Hard-refusal entrypoint is static and exits with code 2.');
  }

  return result(
    scriptPath,
    'FAIL',
    `Expected static hard-refusal script with exit code 2 and no Playwright import.`
  );
}

async function checkServiceBoundaries(): Promise<CheckResult[]> {
  const previous = process.env.ALLOW_SECONDARY_COMMENT_SWARM;
  process.env.ALLOW_SECONDARY_COMMENT_SWARM = 'true';
  try {
    const dopamineCount = await new DopamineService().deployGhostFleet('KAREN_AI', 'https://youtu.be/test', 5);
    const dispatchResult = await new GhostCommenter().dispatchSwarm('https://youtu.be/test', ['blocked']);
    return [
      dopamineCount === 0
        ? result('dopamine_service', 'PASS', 'deployGhostFleet returns 0 even when env requests secondary comments.')
        : result('dopamine_service', 'FAIL', `deployGhostFleet returned ${dopamineCount}.`),
      dispatchResult.attempted === 0 && dispatchResult.posted === 0 && dispatchResult.failed === 0
        ? result('ghost_commenter', 'PASS', 'GhostCommenter dispatch is a no-op.')
        : result('ghost_commenter', 'FAIL', `GhostCommenter returned ${JSON.stringify(dispatchResult)}.`),
    ];
  } finally {
    if (previous === undefined) {
      delete process.env.ALLOW_SECONDARY_COMMENT_SWARM;
    } else {
      process.env.ALLOW_SECONDARY_COMMENT_SWARM = previous;
    }
  }
}

async function main(): Promise<void> {
  const checks: CheckResult[] = [
    checkPackageScripts(),
    checkNoGhostUploadOptIn(),
    checkNoUnsafeFallbackDefaults(),
    ...disabledScripts.map(checkDisabledScript),
    ...await checkServiceBoundaries(),
  ];

  for (const check of checks) {
    console.log(`[GROWTH-COMPLIANCE] ${check.key}: ${check.status} ${check.message}`);
  }

  if (checks.some(check => check.status === 'FAIL')) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`[GROWTH-COMPLIANCE] ERROR ${error.message}`);
  process.exit(1);
});
