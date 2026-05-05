import {existsSync} from 'node:fs';
import {spawn, spawnSync} from 'node:child_process';
import path from 'node:path';

const argv = process.argv.slice(2);
const wantsCiMode = argv.includes('--ci');
const wantsDryRun = argv.includes('--dry-run');
const passthroughArgs = argv.filter(arg => arg !== '--ci' && arg !== '--dry-run');

const isWindows = process.platform === 'win32';
const isCi = wantsCiMode || process.env.CI === 'true';
const hasLowMemoryHint = ['LOW_MEMORY', 'JEST_LOW_MEMORY', 'NODE_LOW_MEMORY'].some(
  key => process.env[key] === 'true',
);
const historyHint = [
  'JEST_WORKER_RETRY',
  'JEST_WORKER_CRASHED',
  'JEST_FORCE_RUN_IN_BAND',
].some(key => process.env[key] === 'true');

function resolveLocalJest() {
  const binName = isWindows ? 'jest.cmd' : 'jest';
  const localPath = path.resolve('node_modules', '.bin', binName);
  return existsSync(localPath) ? localPath : null;
}

function resolvePathJest() {
  const probe = isWindows
    ? spawnSync('where.exe', ['jest'], {encoding: 'utf8'})
    : spawnSync('which', ['jest'], {encoding: 'utf8'});

  if (probe.status !== 0) {
    return null;
  }

  return probe.stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean) || null;
}

function buildStableArgs() {
  const stableArgs = [];

  if (isCi || isWindows || hasLowMemoryHint || historyHint) {
    stableArgs.push('--runInBand');
  } else {
    stableArgs.push('--maxWorkers=50%');
  }

  if (isCi && !passthroughArgs.includes('--ci')) {
    stableArgs.push('--ci');
  }

  return stableArgs;
}

function quoteForShell(value) {
  if (!/\s/.test(value)) {
    return value;
  }

  return `"${value.replace(/"/g, '\\"')}"`;
}

function spawnInShell(command) {
  if (isWindows) {
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
      shell: false,
    });
  }

  return spawn(command, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
    shell: true,
  });
}

const stableArgs = buildStableArgs();
const explicitCommand = process.env.JEST_COMMAND?.trim() || process.env.TEST_COMMAND?.trim() || '';
const jestBin = explicitCommand ? null : resolveLocalJest() || resolvePathJest();
const fallbackCommand =
  process.env.JEST_FALLBACK_COMMAND?.trim() ||
  process.env.TEST_FALLBACK_COMMAND?.trim() ||
  'npm run lint';

if (explicitCommand) {
  const command = `${explicitCommand} ${[...stableArgs, ...passthroughArgs].map(quoteForShell).join(' ')}`.trim();

  if (wantsDryRun) {
    console.log(JSON.stringify({
      mode: 'explicit-command',
      command,
      stableArgs,
      passthroughArgs,
    }, null, 2));
    process.exit(0);
  }

  const child = spawnInShell(command);

  child.on('exit', code => process.exit(code ?? 1));
  child.on('error', error => {
    console.error(`[test:safe] Failed to execute explicit test command: ${error.message}`);
    process.exit(1);
  });
} else if (jestBin) {
  const commandArgs = [...stableArgs, ...passthroughArgs];

  if (wantsDryRun) {
    console.log(JSON.stringify({
      mode: 'jest-binary',
      command: jestBin,
      args: commandArgs,
      stableArgs,
      passthroughArgs,
    }, null, 2));
    process.exit(0);
  }

  const child = spawn(jestBin, commandArgs, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
    shell: false,
  });

  child.on('exit', code => process.exit(code ?? 1));
  child.on('error', error => {
    console.error(`[test:safe] Failed to execute Jest: ${error.message}`);
    process.exit(1);
  });
} else {
  const command = `${fallbackCommand} ${passthroughArgs.map(quoteForShell).join(' ')}`.trim();

  if (wantsDryRun) {
    console.log(JSON.stringify({
      mode: 'fallback-command',
      command,
      reason: 'jest-not-installed',
      passthroughArgs,
    }, null, 2));
    process.exit(0);
  }

  console.warn(`[test:safe] Jest is not installed; falling back to "${fallbackCommand}".`);

  const child = spawnInShell(command);

  child.on('exit', code => process.exit(code ?? 1));
  child.on('error', error => {
    console.error(`[test:safe] Failed to execute fallback test command: ${error.message}`);
    process.exit(1);
  });
}
