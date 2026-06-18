import fs from 'fs';
import path from 'path';

const PLAYWRIGHT_CACHE_PATH = path.join(
  process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local'),
  'ms-playwright',
  'chromium_headless_shell-1217',
  'chrome-headless-shell-win64',
  'chrome-headless-shell.exe'
);

const COMMON_BROWSER_PATHS = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  PLAYWRIGHT_CACHE_PATH,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe') : undefined,
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : undefined,
].filter(Boolean) as string[];

function main() {
  const found = COMMON_BROWSER_PATHS.find(candidate => fs.existsSync(candidate));

  if (found) {
    console.log(`[BROWSER-RUNTIME] READY ${found}`);
    return;
  }

  console.error('[BROWSER-RUNTIME] FAILED: no Playwright Chromium, Chrome, or Edge executable found.');
  console.error('[BROWSER-RUNTIME] Fix with: npx playwright install chromium');
  console.error('[BROWSER-RUNTIME] Or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=C:\\Path\\To\\chrome.exe');
  process.exit(2);
}

main();
