import { execSync } from 'child_process';
import path from 'path';

console.log('--- Environment Diagnostics ---');
console.log('CWD:', process.cwd());
console.log('PLAYWRIGHT_BROWSERS_PATH:', process.env.PLAYWRIGHT_BROWSERS_PATH);

try {
    const output = execSync('npx playwright --version', { encoding: 'utf-8' });
    console.log('Playwright Version:', output.trim());
} catch (error: any) {
    console.error('Failed to get Playwright version:', error.message);
}

try {
    console.log('Attempting to list browsers...');
    const output = execSync('npx playwright install --help', { encoding: 'utf-8' });
    console.log('Install Help:', output);
} catch (error: any) {
    console.error('Failed to run install help:', error.message);
}
