import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

const targetDir = path.join(process.cwd(), '.playwright-browsers');
process.env.PLAYWRIGHT_BROWSERS_PATH = targetDir;

console.log('--- Playwright Installer ---');
console.log('Target Dir:', targetDir);

if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
}

try {
    console.log('Starting installation...');
    // Use stdio: 'inherit' to pipe output directly to the console
    execSync('npx playwright install chromium', { stdio: 'inherit', env: process.env });
    console.log('Installation complete.');
} catch (error: any) {
    console.error('Installation failed:', error.message);
}
