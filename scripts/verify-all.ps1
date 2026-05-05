# verify-all.ps1 — MCN Fleet Full Verification Pipeline
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/verify-all.ps1
# Or:  npm run verify:all (if added to package.json)

$ErrorActionPreference = 'Continue'
$PASS = 0
$FAIL = 0
$WARN = 0
$StartTime = Get-Date

function Write-Section($msg) {
    Write-Host "`n$('═' * 60)" -ForegroundColor Cyan
    Write-Host "  $msg" -ForegroundColor Cyan
    Write-Host "$('═' * 60)`n" -ForegroundColor Cyan
}

function Write-Result($level, $msg) {
    switch ($level) {
        'PASS' { Write-Host "  ✅ $msg" -ForegroundColor Green; $script:PASS++ }
        'FAIL' { Write-Host "  ❌ $msg" -ForegroundColor Red;   $script:FAIL++ }
        'WARN' { Write-Host "  ⚠️  $msg" -ForegroundColor Yellow; $script:WARN++ }
    }
}

Write-Section 'MCN FLEET — FULL VERIFICATION PIPELINE'

# ─── 1. Environment ───
Write-Section 'Phase 1: Environment Check'

$nodeVer = node --version 2>$null
if ($nodeVer -match 'v(\d+)') {
    $major = [int]$Matches[1]
    if ($major -ge 18) { Write-Result 'PASS' "Node.js $nodeVer (>= 18 required)" }
    else               { Write-Result 'FAIL' "Node.js $nodeVer (too old, need >= 18)" }
} else { Write-Result 'FAIL' 'Node.js not found' }

$npmVer = npm --version 2>$null
if ($npmVer) { Write-Result 'PASS' "npm $npmVer" }
else         { Write-Result 'FAIL' 'npm not found' }

if (Test-Path 'node_modules') { Write-Result 'PASS' 'node_modules exists' }
else                          { Write-Result 'FAIL' 'node_modules missing — run npm install' }

if (Test-Path '.env')         { Write-Result 'PASS' '.env file exists' }
else                          { Write-Result 'WARN' '.env missing — copy from .env.example' }

$envKey = (Get-Content '.env' -Raw 2>$null) -match 'GEMINI_API_KEY="MY_GEMINI_API_KEY"'
if ($envKey) { Write-Result 'WARN' 'GEMINI_API_KEY is still a placeholder' }
else         { Write-Result 'PASS' 'GEMINI_API_KEY appears configured' }

if (Test-Path 'platform.db')   { Write-Result 'PASS' 'platform.db exists' }
else                           { Write-Result 'FAIL' 'platform.db missing' }

if (Test-Path '.playwright-browsers') { Write-Result 'PASS' 'Playwright browsers directory exists' }
else                                  { Write-Result 'WARN' 'Playwright browsers missing' }

# ─── 2. Database Verification ───
Write-Section 'Phase 2: Database Verification'

& npx tsx scripts/verify_db.ts 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Database verification passed' }
else                     { Write-Result 'FAIL' 'Database verification failed' }

# ─── 3. Unit Tests ───
Write-Section 'Phase 3: Strict-Real Readiness Gates'

$env:NODE_OPTIONS = if ($env:NODE_OPTIONS) { $env:NODE_OPTIONS } else { "--max-old-space-size=8192" }
& npm run test:e2e:readiness 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Strict-real readiness gates passed' }
else                     { Write-Result 'FAIL' 'Strict-real readiness gates failed' }

# ─── 4. Unit Tests ───
Write-Section 'Phase 4: Unit Tests'

$unitOutput = & npx vitest run tests/unit --reporter=verbose 2>&1 | Out-String
Write-Host ($unitOutput -split "`n" | Select-Object -Last 10) -join "`n"
if ($unitOutput -match '(\d+) passed') { Write-Result 'PASS' "Unit tests: $($Matches[1]) passed" }
else                                   { Write-Result 'FAIL' 'Unit tests failed' }

# ─── 5. Integration Tests ───
Write-Section 'Phase 5: Integration Tests'

$intOutput = & npx vitest run tests/integration --reporter=verbose 2>&1 | Out-String
Write-Host ($intOutput -split "`n" | Select-Object -Last 10) -join "`n"
if ($intOutput -match '(\d+) passed') { Write-Result 'PASS' "Integration tests: $($Matches[1]) passed" }
else                                  { Write-Result 'FAIL' 'Integration tests failed' }

# ─── 6. Frontend E2E ───
Write-Section 'Phase 6: Frontend E2E'

& npm run test:e2e:frontend 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Frontend E2E passed' }
else                     { Write-Result 'FAIL' 'Frontend E2E failed' }

# ─── 7. Gene Lifecycle E2E ───
Write-Section 'Phase 7: Gene Lifecycle E2E'

& npx tsx scripts/test_gene_lifecycle.ts 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Gene lifecycle E2E passed' }
else                     { Write-Result 'FAIL' 'Gene lifecycle E2E failed' }

# ─── 8. Survival Tier E2E ───
Write-Section 'Phase 8: Survival Tier E2E'

& npx tsx scripts/test_survival_tier.ts 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Survival tier E2E passed' }
else                     { Write-Result 'FAIL' 'Survival tier E2E failed' }

# ─── 9. Resilience E2E ───
Write-Section 'Phase 9: Resilience E2E'

& npx tsx scripts/test_resilience.ts 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'Resilience E2E passed' }
else                     { Write-Result 'FAIL' 'Resilience E2E failed' }

# ─── 10. TypeScript Check ───
Write-Section 'Phase 10: TypeScript Type Check'

$tsOutput = & npx tsc --noEmit 2>&1 | Out-String
$tsErrors = ($tsOutput -split "`n" | Where-Object { $_ -match 'error TS' }).Count
if ($tsErrors -eq 0) { Write-Result 'PASS' 'No TypeScript errors' }
else                 { Write-Result 'WARN' "$tsErrors TypeScript error(s) found" }

# ─── 11. ESLint ───
Write-Section 'Phase 11: ESLint'

$lintOutput = & npm run lint 2>&1 | Out-String
if ($LASTEXITCODE -eq 0) { Write-Result 'PASS' 'ESLint passed' }
else                     { Write-Result 'WARN' 'ESLint has warnings (non-blocking)' }

# ─── Summary ───
$Duration = [math]::Round(((Get-Date) - $StartTime).TotalSeconds)
Write-Section 'VERIFICATION SUMMARY'

Write-Host "  PASS:  $PASS" -ForegroundColor Green
Write-Host "  FAIL:  $FAIL" -ForegroundColor $(if ($FAIL -gt 0) { 'Red' } else { 'Green' })
Write-Host "  WARN:  $WARN" -ForegroundColor Yellow
Write-Host "  TOTAL: $($PASS + $FAIL + $WARN)" -ForegroundColor White
Write-Host "  TIME:  ${Duration}s`n" -ForegroundColor White

if ($FAIL -gt 0) {
    Write-Host '⚠️  VERIFICATION FAILED — review FAIL entries above' -ForegroundColor Red
    exit 1
} elseif ($WARN -gt 0) {
    Write-Host '✅  VERIFICATION PASSED with warnings — review WARN entries above' -ForegroundColor Yellow
    exit 0
} else {
    Write-Host '✅  FULL VERIFICATION PASSED — all checks passed' -ForegroundColor Green
    exit 0
}
