import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const browsersPath = path.join(process.cwd(), '.playwright-browsers');
if (!fs.existsSync(browsersPath)) {
    fs.mkdirSync(browsersPath, { recursive: true });
}

console.log(`Starting Playwright install. BROWSERS_PATH=${browsersPath}`);

const result = spawnSync('npx', ['playwright', 'install', 'chromium', '--with-deps'], {
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersPath, DEBUG: 'pw:browser*' },
    stdio: 'pipe',
    encoding: 'utf-8',
    cwd: process.cwd()
});

console.log('--- STDOUT ---');
console.log(result.stdout);
console.log('--- STDERR ---');
console.log(result.stderr);
console.log(`Status: ${result.status}`);

fs.writeFileSync('install_debug.log', `STDOUT:\n${result.stdout}\n\nSTDERR:\n${result.stderr}\n\nStatus: ${result.status}`);
