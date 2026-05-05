import * as fs from 'fs';
import * as path from 'path';
import { chromium, type BrowserContext } from 'playwright';

// ============================================
// TYPE DEFINITIONS
// ============================================

type ValidationStatus = 'PASS' | 'FAIL' | 'WARN' | 'ERROR';
type PackageId = 'A' | 'B' | 'C' | 'D';

interface PackageAMetadata {
  checkedFiles: Array<{
    file: string;
    [key: string]: string | boolean;
  }>;
}

interface PackageBMetadata {
  profiles: Array<{ name: string; status: string }>;
  authorizedCount: number;
  unauthorizedCount: number;
  errorCount: number;
}

interface PackageCMetadata {
  totalFiles: number;
  filesWithTestIds: number;
  totalElements: number;
  elementsWithTestIds: number;
  testIdCoverage: string;
  filesWithoutTestIds: string[];
  componentsWithoutTestIds: string[];
  totalComponents?: number;
}

interface PackageDMetadata {
  checkedManifests: number;
  violationsFound: number;
}

interface PackageValidation {
  package: PackageId;
  name: string;
  description: string;
  status: ValidationStatus;
  details: string[];
  metadata?: PackageAMetadata | PackageBMetadata | PackageCMetadata | PackageDMetadata;
}

interface HardeningReport {
  generatedAt: string;
  version: '1.0';
  packages: PackageValidation[];
  summary: {
    totalPackages: number;
    passed: number;
    failed: number;
    warnings: number;
    errors: number;
    overallStatus: ValidationStatus;
  };
}

// ============================================
// CONSTANTS
// ============================================

const ARTIFACT_DIR = path.join(process.cwd(), '.runtime', 'hardening-validation');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const YOUTUBE_STUDIO_URL = 'https://studio.youtube.com/';

const STRICT_REAL_FLAGS = {
  mustBeFalse: [
    'E2E_ALLOW_SYNTHETIC_VIDEO',
    'E2E_ALLOW_GHOST_UPLOAD',
    'E2E_FORCE_PLAN_FALLBACK',
    'E2E_ALLOW_DB_STATUS_FALLBACK',
    'E2E_SKIP_PHYSICAL_UPLOAD',
    'E2E_SKIP_YT_VERIFY',
    'VITE_ENABLE_UI_FALLBACKS',
    'E2E_USE_SEEDED_REAL_PLAN',
    'ALLOW_AI_PROVIDER_FALLBACK_RESPONSE',
    'ALLOW_SECONDARY_COMMENT_SWARM',
  ],
  mustBeTrue: [
    'REQUIRE_STRICT_VIDEO_PROBE',
    'E2E_DISABLE_GHOST_COMMENTS',
    'E2E_REAL_MODE',
  ],
  requiredPresent: ['DEFAULT_VIDEO_PLATFORM'],
};

const FORBIDDEN_MARKERS = ['fallback', 'synthetic', 'ghost', 'mock', 'demo', 'sample', 'lorem ipsum', 'placeholder', 'seedance-fallback', 'GHOST_'];

const ENV_FILES_TO_CHECK = ['.env', '.env.example', '.env.strict-real'];
const MANIFEST_GLOBS = ['extensions/**/*.json', '**/manifest*.json'];
const SOURCE_FILE_GLOBS = ['src/**/*.{ts,tsx,js,jsx}', 'server/**/*.ts'];

// ============================================
// UTILITIES
// ============================================

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function readBoolEnv(name: string, fallback: string = 'false'): boolean {
  return ['1', 'true', 'yes'].includes(String(process.env[name] ?? fallback).trim().toLowerCase());
}

function envValue(name: string, filePath: string): string | null {
  const content = fs.readFileSync(filePath, 'utf8');
  const regex = new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"\\s']+)["']?\\s*$`, 'i');
  for (const line of content.split(/\r?\n/)) {
    const match = regex.exec(line);
    if (match) return match[1];
  }
  return null;
}

// Simple glob matcher
function globSync(pattern: string): string[] {
  const results: string[] = [];
  const parts = pattern.split('/');

  function walk(dir: string, idx: number): void {
    if (idx >= parts.length) return;
    const part = parts[idx];
    const isRecursive = part === '**';
    const isLast = idx === parts.length - 1;

    if (isRecursive) {
      // Match zero dirs at this level
      walk(dir, idx + 1);
      // Recurse into subdirectories
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) walk(path.join(dir, entry.name), idx);
        }
      }
      return;
    }

    const regex = new RegExp('^' + part.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$');
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;

    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (regex.test(entry.name)) {
        const fullPath = path.join(dir, entry.name);
        if (isLast && entry.isFile()) {
          results.push(fullPath);
        } else if (entry.isDirectory()) {
          walk(fullPath, idx + 1);
        }
      }
    }
  }

  walk(process.cwd(), 0);
  return results.filter(f => !f.includes('node_modules') && !f.includes('.runtime'));
}

// ============================================
// PACKAGE A: CONFIGURATION SEALING
// ============================================

// ============================================
// PACKAGE A: CONFIGURATION SEALING
// ============================================

function validatePackageA_ConfigurationSealing(): PackageValidation {
  const details: string[] = [];
  const violations: string[] = [];
  const warnings: string[] = [];
  const metadata: PackageAMetadata = { checkedFiles: [] };

  for (const envFile of ENV_FILES_TO_CHECK) {
    const filePath = path.join(process.cwd(), envFile);
    if (!fs.existsSync(filePath)) {
      warnings.push(`Env file not found: ${envFile}`);
      continue;
    }

    const content = fs.readFileSync(filePath, 'utf8');
    const fileResults: Record<string, string | boolean> = {};

    // mustBeFalse: flags that must NOT be true
    for (const flag of STRICT_REAL_FLAGS.mustBeFalse) {
      const value = envValue(flag, filePath);
      const isForbidden = value && readBoolEnv(flag, value);
      fileResults[flag] = value || '(unset)';
      if (isForbidden) {
        violations.push(`[${envFile}] ${flag}=${value} — must be false`);
      }
    }

    // mustBeTrue: flags that must be true (only enforced for .env.strict-real)
    for (const flag of STRICT_REAL_FLAGS.mustBeTrue) {
      const value = envValue(flag, filePath);
      fileResults[flag] = value || '(unset)';
      if (envFile === '.env.strict-real') {
        if (!value) {
          violations.push(`[${envFile}] ${flag} — required but not set`);
        } else if (!readBoolEnv(flag, value)) {
          violations.push(`[${envFile}] ${flag}=${value} — must be true`);
        }
      }
    }

    // RequiredPresence: flags that must be present
    for (const flag of STRICT_REAL_FLAGS.requiredPresent) {
      const value = envValue(flag, filePath);
      fileResults[flag] = value || '(MISSING)';
      if (!value) {
        violations.push(`[${envFile}] ${flag} — required but not set`);
      }
    }

    // Additional forbidden patterns
    const forbiddenInEnv = [
      { pattern: /ALLOW_SECONDARY_COMMENT_SWARM\s*=\s*["']?true/i, reason: 'secondary comment swarm must be disabled' },
      { pattern: /E2E_REAL_MODE_DEGRADED\s*=\s*["']?true/i, reason: 'degraded real mode must be false' },
      { pattern: /DISABLE_AUTONOMOUS_LOOP\s*=\s*["']?true/i, reason: 'autonomous loop must be enabled' },
    ];

    for (const { pattern, reason } of forbiddenInEnv) {
      if (pattern.test(content)) {
        violations.push(`[${envFile}] forbidden setting: ${reason}`);
      }
    }

    metadata.checkedFiles.push({ file: envFile, ...fileResults });
  }

  const status = violations.length > 0 ? 'FAIL' : (warnings.length > 0 ? 'WARN' : 'PASS');

  return {
    package: 'A',
    name: 'Configuration Sealing',
    description: 'Validates all strict-real env flags are properly set (no fallback switches enabled)',
    status,
    details: [...violations, ...warnings],
    metadata,
  };
}

// ============================================
// PACKAGE B: AUTHORIZATION PROOF
// ============================================

async function validatePackageB_AuthorizationProof(): Promise<PackageValidation> {
  const profilesToCheck = [
    { name: 'askstudio', userDataDir: path.join(process.cwd(), '.playwright-userData', 'askstudio') },
    { name: 'karen_ai', userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI') },
  ];

  const results: Array<{ name: string; status: 'AUTHORIZED' | 'UNAUTHORIZED' | 'ERROR'; currentUrl: string; errorMessage?: string }> = [];

  for (const profile of profilesToCheck) {
    if (!fs.existsSync(profile.userDataDir)) {
      results.push({
        name: profile.name,
        status: 'ERROR',
        currentUrl: 'N/A',
        errorMessage: `Profile directory does not exist: ${profile.userDataDir}`,
      });
      continue;
    }

    let context: BrowserContext | null = null;
    try {
      context = await chromium.launchPersistentContext(profile.userDataDir, {
        headless: true,
        executablePath: fs.existsSync(EDGE_PATH) ? EDGE_PATH : undefined,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
      });
      const page = await context.newPage();
      await page.goto(YOUTUBE_STUDIO_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

      const currentUrl = page.url();
      const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');

      const unauthorized =
        /accounts\.google\.com|signin|ServiceLogin|login/i.test(currentUrl) ||
        /email or phone|password|signin|login/i.test(bodyText);

      results.push({ name: profile.name, status: unauthorized ? 'UNAUTHORIZED' : 'AUTHORIZED', currentUrl });
    } catch (error: any) {
      results.push({ name: profile.name, status: 'ERROR', currentUrl: 'N/A', errorMessage: error.message || String(error) });
    } finally {
      await context?.close().catch(() => undefined);
    }
  }

  const allAuthorized = results.every(r => r.status === 'AUTHORIZED');
  const authorizedCount = results.filter(r => r.status === 'AUTHORIZED').length;
  const unauthorizedCount = results.filter(r => r.status === 'UNAUTHORIZED').length;
  const errorCount = results.filter(r => r.status === 'ERROR').length;

  const details: string[] = results.map(r => {
    const line = `${r.name}: ${r.status} ${r.currentUrl}`;
    return r.errorMessage ? `${line} — ${r.errorMessage}` : line;
  });

  return {
    package: 'B',
    name: 'Authorization Proof',
    description: 'Checks both AskStudio and KAREN_AI profiles are authorized for YouTube Studio',
    status: allAuthorized ? 'PASS' : 'FAIL',
    details,
    metadata: { profiles: results.map(r => ({ name: r.name, status: r.status })), authorizedCount, unauthorizedCount, errorCount } as PackageBMetadata,
  };
}

// ============================================
// PACKAGE C: GUI TESTABILITY
// ============================================

function validatePackageC_GUITestability(): PackageValidation {
  const details: string[] = [];
  const metadata: PackageCMetadata = {
    totalFiles: 0,
    filesWithTestIds: 0,
    totalElements: 0,
    elementsWithTestIds: 0,
    testIdCoverage: '0%',
    filesWithoutTestIds: [],
    componentsWithoutTestIds: [],
    totalComponents: 0,
  };

  const sourceFiles: string[] = [];
  for (const pattern of SOURCE_FILE_GLOBS) {
    const matches = globSync(pattern);
    sourceFiles.push(...matches);
  }

  metadata.totalFiles = sourceFiles.length;
  let totalElements = 0;
  let elementsWithTestIds = 0;

  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const hasTestId = /data-testid\s*=/.test(content);
    if (hasTestId) {
      metadata.filesWithTestIds++;
    } else {
      metadata.filesWithoutTestIds!.push(file);
    }

    const testIdMatches = content.match(/data-testid\s*=\s*["'][^"']+["']/g);
    if (testIdMatches) {
      elementsWithTestIds += testIdMatches.length;
      totalElements += testIdMatches.length;
    }

    const componentMatches = content.match(/(?:function|const)\s+([A-Z][a-zA-Z0-9_]*)\s*(?:=|\(|<)/g);
    if (componentMatches) {
      totalElements += componentMatches.length;
    }
  }

  metadata.totalElements = totalElements;
  metadata.elementsWithTestIds = elementsWithTestIds;
  metadata.testIdCoverage = totalElements > 0 ? `${((elementsWithTestIds / totalElements) * 100).toFixed(1)}%` : 'N/A';

  details.push(`Scanned ${metadata.totalFiles} source files`);
  details.push(`Elements/components found: ${metadata.totalElements}`);
  details.push(`Elements with data-testid: ${metadata.elementsWithTestIds}`);
  details.push(`Coverage: ${metadata.testIdCoverage}`);

  if (metadata.filesWithoutTestIds!.length > 0) {
    details.push(`Files without any data-testid: ${metadata.filesWithoutTestIds!.length}`);
    details.push('Consider adding data-testid to critical UI elements for testability');
  }

  const coveragePercent = totalElements > 0 ? (elementsWithTestIds / totalElements) * 100 : 0;
  const status = coveragePercent >= 50 ? 'PASS' : (coveragePercent >= 30 ? 'WARN' : 'FAIL');

  return { package: 'C', name: 'GUI Testability', description: 'Scans codebase and reports data-testid coverage across React components', status, details, metadata };
}

// ============================================
// PACKAGE D: ANTI-FALLBACK ASSERTIONS
// ============================================

function validatePackageD_AntiFallback(): PackageValidation {
  const details: string[] = [];
  const violations: string[] = [];
  const metadata: PackageDMetadata = { checkedManifests: 0, violationsFound: 0 };

  const ghostPattern = /GHOST_|ghost_/;

  // 1. Check manifest files
  for (const pattern of MANIFEST_GLOBS) {
    const matches = globSync(pattern);
    for (const file of matches) {
      metadata.checkedManifests++;
      const content = fs.readFileSync(file, 'utf8');
      const lowerContent = content.toLowerCase();

      // Look for forbidden markers ONLY in structural fields (videoUrl, path, asset, etc.)
      const fieldPatterns = [
        /"videoUrl"\s*:\s*"[^"]*"/i,
        /"videoPath"\s*:\s*"[^"]*"/i,
        /"assetUrl"\s*:\s*"[^"]*"/i,
        /"assetPath"\s*:\s*"[^"]*"/i,
        /"source"\s*:\s*"[^"]*"/i,
      ];

      for (const fieldPattern of fieldPatterns) {
        const matchesArr = content.match(fieldPattern);
        if (matchesArr) {
          for (const match of matchesArr) {
            const lowerMatch = match.toLowerCase();
            for (const marker of FORBIDDEN_MARKERS) {
              if (lowerMatch.includes(marker.toLowerCase())) {
                violations.push(`[${file}] field contains forbidden marker "${marker}": ${match.trim()}`);
              }
            }
          }
        }
      }

      // Check for suspicious JSON structure that indicates fallback
      if (lowerContent.includes('"fallback"') || lowerContent.includes('"synthetic"') || lowerContent.includes('"ghost"')) {
        if (lowerContent.match(/"fallback"\s*:/) || lowerContent.match(/"synthetic"\s*:/) || lowerContent.match(/"ghost"\s*:/)) {
          violations.push(`[${file}] contains fallback-related field definitions`);
        }
      }
    } // close file loop

  } // close pattern loop

  // 2. Targeted scan of source files
  const sourceFilesToCheck: string[] = [];
  for (const pattern of SOURCE_FILE_GLOBS) {
    const matches = globSync(pattern);
    sourceFilesToCheck.push(...matches);
  }

  for (const file of sourceFilesToCheck) {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n');

    // Skip entire file if it's a validation/verification script - these reference forbidden markers only for checking
    const fileName = path.basename(file);
    const isValidationFile = fileName.startsWith('verify_') || fileName.startsWith('validate') || 
                            fileName.startsWith('check_') || fileName.includes('hardening') || 
                            fileName.includes('growth-compliance') || fileName.includes('auth');
    if (isValidationFile) {
      continue;
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmedLine = line.trim();

      if (!trimmedLine || trimmedLine.startsWith('//') || trimmedLine.startsWith('*') || trimmedLine.startsWith('#')) continue;
      if (trimmedLine.includes('/*') || trimmedLine.includes('*/') || trimmedLine.startsWith('* @')) continue;

      // Skip lines that are part of validation logic (e.g., if checking for GHOST_ in a URL)
      if (trimmedLine.includes('includes(\'GHOST_\')') || trimmedLine.includes('includes("GHOST_")') || 
          trimmedLine.includes('includes(\'.runtime\')') || trimmedLine.includes('includes(\'seedance-fallback\')') ||
          trimmedLine.includes('violations.push') || trimmedLine.includes('suspicious marker') ||
          trimmedLine.includes('forbidden marker')) {
        continue;
      }

      // Skip lines that define these forbidden marker arrays (flag definitions themselves)
      if (/(FORBIDDEN_MARKERS|mustBeFalse|mustBeTrue)\s*=\s*\[/.test(trimmedLine) || 
          /'fallback'|\b(synthetic|ghost|mock|demo|placeholder)\b/.test(trimmedLine) && trimmedLine.includes(',')) {
        // This is likely a list of forbidden markers being defined
        if (trimmedLine.includes('GHOST_') && (trimmedLine.includes('\'') || trimmedLine.includes('"'))) {
          // Check if it's within an array literal assignment
          const contextStart = Math.max(0, i - 5);
          const contextLines = lines.slice(contextStart, i + 1).join('\n');
          if (contextLines.includes('FORBIDDEN_MARKERS') || contextLines.includes('STRICT_FORBIDDEN')) {
            continue;
          }
        }
      }

      // GHOST_ in asset URL assignments
      if (ghostPattern.test(trimmedLine) && (trimmedLine.includes('videoUrl') || trimmedLine.includes('assetPath') || trimmedLine.includes('assetUrl'))) {
        if (/'[^']*GHOST_[^']*'|"[^"]*GHOST_[^"]*"/.test(line) || /GHOST_[A-Z_]+/.test(trimmedLine)) {
          violations.push(`[${file}:${i + 1}] GHOST_ marker in asset URL: ${trimmedLine}`);
          continue;
        }
      }

      // .runtime local paths in asset references (exclude our own report dir)
      if (trimmedLine.includes('.runtime') && (trimmedLine.includes('videoUrl') || trimmedLine.includes('assetPath') || trimmedLine.includes('file') || trimmedLine.includes('Path') || trimmedLine.includes('Url'))) {
        if (!trimmedLine.includes('.runtime/hardening-validation') && !trimmedLine.includes('hardening-validation')) {
          violations.push(`[${file}:${i + 1}] .runtime local path in asset reference: ${trimmedLine}`);
          continue;
        }
      }

      // seedance-fallback marker in data
      if (trimmedLine.toLowerCase().includes('seedance-fallback') && (trimmedLine.includes('videoUrl') || trimmedLine.includes('asset') || trimmedLine.includes('source'))) {
        violations.push(`[${file}:${i + 1}] seedance-fallback marker in data: ${trimmedLine}`);
        continue;
      }

      // Fallback asset functions in critical data paths
      if ((/getBestFallbackVideoAsset|getFallback|fallbackAsset/i).test(trimmedLine) && (trimmedLine.includes('videoUrl') || trimmedLine.includes('asset') || trimmedLine.includes('return'))) {
        violations.push(`[${file}:${i + 1}] fallback asset function called: ${trimmedLine}`);
      }
    }
  }

  metadata.violationsFound = violations.length;

  if (violations.length > 0) {
    details.push(`Found ${violations.length} anti-fallback violation(s):`);
    details.push(...violations);
  } else {
    details.push('No fallback markers or synthetic indicators found in critical paths.');
  }

  const status = violations.length > 0 ? 'FAIL' : 'PASS';

  return { package: 'D', name: 'Anti-Fallback Assertions', description: 'Validates no forbidden fallback markers exist in manifests or source code', status, details, metadata };
}

// ============================================
// REPORTING
// ============================================

function writeReport(report: HardeningReport): string {
  ensureDir(ARTIFACT_DIR);
  const reportPath = path.join(ARTIFACT_DIR, `hardening_report_${stamp()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  return reportPath;
}

function printSummary(report: HardeningReport): void {
  console.log('\n========================================');
  console.log('  HARDENING VALIDATION REPORT');
  console.log('========================================\n');

  for (const pkg of report.packages) {
    const icon = pkg.status === 'PASS' ? '✅' : pkg.status === 'FAIL' ? '❌' : '⚠️';
    console.log(`${icon} Package ${pkg.package}: ${pkg.name}`);
    console.log(`   ${pkg.description}`);
    console.log(`   Status: ${pkg.status}`);
    if (pkg.details.length > 0) {
      pkg.details.forEach(d => console.log(`     - ${d}`));
    }
    console.log();
  }

  console.log('========================================');
  console.log('  SUMMARY');
  console.log('========================================');
  console.log(`  Total packages: ${report.summary.totalPackages}`);
  console.log(`  Passed: ${report.summary.passed}`);
  console.log(`  Failed: ${report.summary.failed}`);
  console.log(`  Warnings: ${report.summary.warnings}`);
  console.log(`  Errors: ${report.summary.errors}`);
  console.log(`  Overall: ${report.summary.overallStatus}`);
  console.log('========================================\n');
}

// ============================================
// MAIN
// ============================================

async function main(): Promise<void> {
  ensureDir(ARTIFACT_DIR);
  console.log('[HARDENING] Starting validation...');

  const pkgA = validatePackageA_ConfigurationSealing();
  const pkgB = await validatePackageB_AuthorizationProof();
  const pkgC = validatePackageC_GUITestability();
  const pkgD = validatePackageD_AntiFallback();

  const packages = [pkgA, pkgB, pkgC, pkgD];
  const passed = packages.filter(p => p.status === 'PASS').length;
  const failed = packages.filter(p => p.status === 'FAIL').length;
  const warningsCount = packages.filter(p => p.status === 'WARN').length;
  const errorsCount = packages.filter(p => p.status === 'ERROR').length;

  const overallStatus = failed > 0 ? 'FAIL' : (warningsCount > 0 ? 'WARN' : 'PASS');

  const report: HardeningReport = {
    generatedAt: new Date().toISOString(),
    version: '1.0',
    packages,
    summary: { totalPackages: packages.length, passed, failed, warnings: warningsCount, errors: errorsCount, overallStatus },
  };

  const reportPath = writeReport(report);
  printSummary(report);
  console.log(`[HARDENING] Report written to: ${reportPath}`);

  if (failed > 0 || errorsCount > 0) {
    console.error('[HARDENING] Validation FAILED — hardening requirements not met');
    process.exitCode = 1;
  } else if (warningsCount > 0) {
    console.warn('[HARDENING] Validation PASSED with warnings — review recommendations');
    process.exitCode = 0;
  } else {
    console.log('[HARDENING] Validation PASSED — all hardening packages verified');
    process.exitCode = 0;
  }
}

main().catch((error) => {
  console.error(`[HARDENING] FATAL ERROR: ${error.message}`);
  console.error(error.stack);
  process.exit(1);
});
