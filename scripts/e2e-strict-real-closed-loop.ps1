<#
  Strict-Real E2E Closed-Loop Verification Orchestrator
  
  Runs the complete strict-real E2E pipeline with closed-loop verification:
  1. Authorization proof (AskStudio + KAREN_AI profiles)
  2. Dev server startup
  3. Preflight checks (health, auth, env seal)
  4. Full pipeline execution (with closed-loop verification)
  5. Certificate generation
  6. Cleanup

  Usage: powershell -File scripts/e2e-strict-real-closed-loop.ps1
#>

$ErrorActionPreference = "Stop"

function Resolve-RepoRoot {
  $repoRoot = $null
  try { $repoRoot = (Resolve-Path ".").Path } catch { $repoRoot = $null }
  if (-not $repoRoot) {
    try { $repoRoot = Split-Path -Parent $PSCommandPath } catch { $repoRoot = $null }
  }
  if (-not $repoRoot) {
    try { $repoRoot = (Get-Location).Path } catch { $repoRoot = $null }
  }
  return $repoRoot
}

function Invoke-Step([string]$name, [scriptblock]$action) {
  Write-Host "[CLOSED-LOOP] $name"
  & $action
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: $name (exit=$LASTEXITCODE)"
  }
}

function Wait-ApiStability {
  param(
    [string]$baseUrl,
    [string[]]$paths,
    [int]$maxRounds = 6,
    [int]$sleepSeconds = 2
  )

  for ($round = 1; $round -le $maxRounds; $round++) {
    $allHealthy = $true
    foreach ($path in $paths) {
      try {
        $response = Invoke-WebRequest -Method Get -Uri "$baseUrl$path" -TimeoutSec 5 -ErrorAction Stop
        if (-not $response -or $response.StatusCode -lt 200 -or $response.StatusCode -ge 300) {
          $allHealthy = $false
          break
        }
      } catch {
        $allHealthy = $false
        break
      }
    }

    if ($allHealthy) {
      Write-Host "[CLOSED-LOOP] API stability probe passed (round $round/$maxRounds)"
      return
    }

    Write-Host "[CLOSED-LOOP] API stability probe not ready yet (round $round/$maxRounds)"
    Start-Sleep -Seconds $sleepSeconds
  }

  throw "[CLOSED-LOOP] API stability probe failed after $maxRounds rounds for $baseUrl"
}

function Stop-ProfileOwners([string]$profileName, [string]$repoRoot = $(Resolve-RepoRoot)) {
  if (-not $repoRoot) {
    Write-Warning "[CLOSED-LOOP] Unable to resolve repo root while cleaning profile locks for $profileName"
    return
  }
  $pathsToCheck = @(
    (Join-Path $repoRoot ".playwright-fleet\$profileName"),
    (Join-Path $repoRoot ".playwright-userData\$profileName")
  )

  foreach ($profilePath in $pathsToCheck) {
    if (-not (Test-Path $profilePath)) { continue }
    $escaped = $profilePath.Replace('\', '\\')
    $owners = @()
    try {
      $owners = Get-CimInstance Win32_Process -ErrorAction Stop |
        Where-Object {
          $_.Name -match '^(chrome|msedge)\.exe$' -and
          ($_.CommandLine -like "*$profilePath*" -or $_.CommandLine -match [regex]::Escape($profilePath) -or $_.CommandLine -match [regex]::Escape($escaped))
        }
    } catch {
      Write-Warning "[CLOSED-LOOP] Get-CimInstance Win32_Process failed (Access Denied / WMI restricted): $_"
    }

    foreach ($owner in $owners) {
      Stop-Process -Id $owner.ProcessId -Force -ErrorAction SilentlyContinue
      Write-Host "[CLOSED-LOOP] stopped stale browser profile owner PID=$($owner.ProcessId) profile=$profileName"
    }

    # Fallback: Clean up browser lock files to allow launching Playwright
    $lockPaths = @(
      (Join-Path $profilePath "SingletonLock"),
      (Join-Path $profilePath "lock"),
      (Join-Path $profilePath "Default\Preferences.bad")
    )
    foreach ($lp in $lockPaths) {
      if (Test-Path $lp) {
        try {
          Remove-Item $lp -Force -ErrorAction Stop
          Write-Host "[CLOSED-LOOP] Removed stale browser lock file: $lp"
        } catch {
          Write-Warning "[CLOSED-LOOP] Failed to remove lock file $($lp): $_"
        }
      }
    }
  }
}

function Invoke-ClosedLoopAttempt {
  param(
    [int]$attempt
  )

  $repoRoot = Resolve-RepoRoot

  # ═══════════════════════════════════════════════════
  # Phase 1: Environment Configuration
  # ═══════════════════════════════════════════════════
  $localNode = $null
  try { $localNode = Join-Path $repoRoot "node_bin" } catch { $localNode = $null }
  if ($localNode -and (Test-Path $localNode)) {
    $env:PATH = "$localNode;" + $env:PATH
    Write-Host "[CLOSED-LOOP] Prepended local Node.js path: $localNode"
  }

  $targetPort = "3001"
  $env:PORT = $targetPort
  $env:E2E_BASE_URL = "http://127.0.0.1:$targetPort"
  $env:AI_PROVIDER_SEQUENCE = "AskStudio"
  if (-not $env:DEFAULT_VIDEO_PLATFORM) {
    $env:DEFAULT_VIDEO_PLATFORM = "geminigen"
  }
  $env:NODE_OPTIONS = "--max-old-space-size=1536"

  # Strict-real flags
  $env:E2E_REAL_MODE = "true"
  $env:E2E_USE_SEEDED_REAL_PLAN = "true"
  $env:E2E_ALLOW_SEEDED_REAL_PLAN = "true"
  $env:E2E_REAL_MODE_DEGRADED = "false"
  $env:E2E_ALLOW_SYNTHETIC_VIDEO = "false"
  $env:E2E_ALLOW_GHOST_UPLOAD = "false"
  $env:E2E_SKIP_PHYSICAL_UPLOAD = "false"
  $env:E2E_SKIP_YT_VERIFY = "false"
  $env:E2E_FORCE_PLAN_FALLBACK = "false"
  $env:E2E_DISABLE_GHOST_COMMENTS = "false"
  $env:E2E_ALLOW_DB_STATUS_FALLBACK = "false"
  $env:E2E_CLEAR_STALE_QUEUE = "true"
  $env:ASKSTUDIO_RUNTIME_PROFILE = "askstudio"
  $env:PLAYWRIGHT_DISABLE_PROXY = "true"
  $env:DISABLE_AUTONOMOUS_ORCHESTRATOR = "true"
  $env:DISABLE_ASKSTUDIO_HARVESTER = "true"
  $env:DISABLE_UNIVERSE_SCHEDULER = "true"
  $env:E2E_ONLY_MANIFEST_PREFIX = "STRICT_REAL_PLAN_"
  $env:E2E_GENERATOR_USE_BUNDLED_CHROMIUM = "false"
  $env:GENERATOR_BROWSER = "chrome"
  $env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = "H:\Program Files\Google\Chrome\Application\chrome.exe"
  $env:HEADLESS = "true"
  $env:YOUTUBE_UPLOAD_HEADLESS = "false"
  $env:E2E_GEMINIGEN_COMPLETION_TIMEOUT_MS = "1800000"
  $env:E2E_GEMINIGEN_INTERCEPT_TIMEOUT_MS = "600000"
  $env:E2E_GEMINIGEN_FETCH_TIMEOUT_MS = "60000"
  $env:GENERATION_LEASE_MS = "3600000"
  $env:DISABLE_AUTONOMOUS_LOOP = "false"
  $env:E2E_SEEDANCE_INTERCEPT_TIMEOUT_MS = "240000"
  $env:E2E_SEEDANCE_COMPLETION_TIMEOUT_MS = "360000"
  $env:STRICT_REAL_AUTH_BLOCKING = "false"
  $env:STRICT_REAL_AUTH_TIMEOUT_MS = "60000"
  $env:STRICT_REAL_AUTH_HOLD_ON_SUCCESS = "false"

  Write-Host "[CLOSED-LOOP] Environment configured for strict-real mode (attempt=$attempt)"

  # ═══════════════════════════════════════════════════
  # Phase 2: Profile Lock Cleanup
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Cleaning generator profile locks"
  Stop-ProfileOwners "profile_GeminiGen_GEMINIGEN" $repoRoot
  Stop-ProfileOwners "profile_GEMINIGEN" $repoRoot

  # ═══════════════════════════════════════════════════
  # Phase 3: Dual-Profile Authorization
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Cleaning profile browser locks before auth"
  Stop-ProfileOwners "askstudio" $repoRoot
  Stop-ProfileOwners "KAREN_AI" $repoRoot
  $askstudioPath = if ($repoRoot) { Join-Path $repoRoot ".playwright-userData\askstudio" } else { $null }
  if ($askstudioPath) {
    Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(chrome|msedge)\.exe$' } | ForEach-Object {
      $cmd = $_.CommandLine
      if ($cmd -and $cmd -like "*$askstudioPath*") {
        Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
        Write-Host "[CLOSED-LOOP] stopped AskStudio browser PID=$($_.Id)"
      }
    }
  }
  Write-Host "[CLOSED-LOOP] Waiting 5s for Chromium lock release"
  Start-Sleep -Seconds 5
  Write-Host "[CLOSED-LOOP] Running verify_strict_real_auth.ts (dual-profile authorization)"
  & npx tsx scripts/verify_strict_real_auth.ts
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: Running verify_strict_real_auth.ts (dual-profile authorization) (exit=$LASTEXITCODE)"
  }

  # ═══════════════════════════════════════════════════
  # Phase 4: Pre-clear Stale Queue
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Pre-clearing stale active queue"
  & npx tsx scripts/clear_e2e_active_queue.ts
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: Pre-clearing stale active queue (exit=$LASTEXITCODE)"
  }

  # ═══════════════════════════════════════════════════
  # Phase 5: Dev Server Startup
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Starting dev server"
  $devServerScript = Join-Path $repoRoot "scripts\dev-server.ps1"
  & $devServerScript start
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 1) {
    throw "[CLOSED-LOOP] Step failed: Starting dev server (exit=$LASTEXITCODE)"
  }

  Write-Host "[CLOSED-LOOP] Waiting for health endpoint"
  $ok = $false
  $lastHealthError = $null
  $restarted = $false
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $raw = (Invoke-WebRequest -Method Get -Uri "$($env:E2E_BASE_URL)/api/health" -TimeoutSec 5 -ErrorAction Stop).Content | ConvertFrom-Json
      if ($raw.status -eq "ok" -and $raw.service -eq "mcn-fleet") {
        Write-Host "[CLOSED-LOOP] Health check passed (attempt $($i+1))"
        $ok = $true
        break
      }
      $lastHealthError = "status=$($raw.status) service=$($raw.service)"
    } catch {
      $lastHealthError = $_.Exception.Message
    }
    if (-not $restarted -and $i -ge 15) {
      Write-Host "[CLOSED-LOOP] Health still failing; restarting dev server"
      & $devServerScript restart
      $restarted = $true
      Start-Sleep -Seconds 3
    }
    Start-Sleep -Seconds 2
  }
  if (-not $ok) {
    throw "Health endpoint did not become ready in time. last=$lastHealthError"
  }
  Write-Host "[CLOSED-LOOP] Waiting for API stability after health pass"
  Wait-ApiStability -baseUrl $env:E2E_BASE_URL -paths @(
    "/api/health",
    "/api/fleet/status",
    "/api/auth/profile/askstudio",
    "/api/auth/profile/karen"
  )

  # ═══════════════════════════════════════════════════
  # Phase 6: Playwright Preflight Specs
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Running Playwright preflight specs"
  & npx playwright test tests/e2e/preflight/ --reporter=list
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: Running Playwright preflight specs (exit=$LASTEXITCODE)"
  }

  # ═══════════════════════════════════════════════════
  # Phase 7: Full Pipeline (with closed-loop verification)
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Running full E2E pipeline with closed-loop verification"
  & npx tsx scripts/e2e_full_pipeline.ts
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: Running full E2E pipeline with closed-loop verification (exit=$LASTEXITCODE)"
  }

  # ═══════════════════════════════════════════════════
  # Phase 8: Certificate Generation
  # ═══════════════════════════════════════════════════
  Write-Host "[CLOSED-LOOP] Generating closed-loop verification certificate"
  & npx tsx scripts/generate_strict_real_e2e_report.ts
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[CLOSED-LOOP] Step failed: Generating closed-loop verification certificate (exit=$LASTEXITCODE)"
  }
}

$attempt = 0
while ($true) {
  $attempt += 1
  try {
    Invoke-ClosedLoopAttempt -attempt $attempt
    Write-Host ""
    Write-Host "[CLOSED-LOOP] ==========================================" -ForegroundColor Green
    Write-Host "[CLOSED-LOOP]  STRICT-REAL CLOSED-LOOP VERIFICATION: PASS" -ForegroundColor Green
    Write-Host "[CLOSED-LOOP] ==========================================" -ForegroundColor Green
    Write-Host ""
    break
  }
  catch {
    $pos = $null
    try { $pos = $_.InvocationInfo.PositionMessage } catch { $pos = $null }

    Write-Host ""
    Write-Host "[CLOSED-LOOP] ==========================================" -ForegroundColor Red
    Write-Host "[CLOSED-LOOP]  STRICT-REAL CLOSED-LOOP VERIFICATION: FAIL" -ForegroundColor Red
    Write-Host "[CLOSED-LOOP] ==========================================" -ForegroundColor Red
    Write-Host "[CLOSED-LOOP] Error: $_" -ForegroundColor Red
    if ($pos) { Write-Host "[CLOSED-LOOP] Position: $pos" -ForegroundColor Red }
    Write-Host ""

    $currentRepoRoot = Resolve-RepoRoot
    if (-not $currentRepoRoot) {
      throw "[CLOSED-LOOP] Unable to resolve repo root for diagnostics."
    }
    $diagDir = Join-Path (Join-Path $currentRepoRoot ".runtime") "strict-real-e2e"
    if (-not (Test-Path $diagDir)) { New-Item -ItemType Directory -Path $diagDir -Force | Out-Null }
    $diagPath = Join-Path $diagDir "failure_$(Get-Date -Format 'yyyyMMdd_HHmmss').log"
    "CLOSED-LOOP FAILURE: $_`n`nPOSITION: $pos`n`n$($_.Exception | Out-String)" | Out-File -FilePath $diagPath -Encoding utf8
    Write-Host "[CLOSED-LOOP] Diagnostic written to: $diagPath" -ForegroundColor Yellow

    Write-Host "[CLOSED-LOOP] Running cleanup..."
    $repoRoot = Resolve-RepoRoot
    $devServerScript = if ($repoRoot) { Join-Path $repoRoot "scripts\dev-server.ps1" } else { "scripts\dev-server.ps1" }
    & $devServerScript stop
    Stop-ProfileOwners "profile_GeminiGen_GEMINIGEN" $repoRoot
    Stop-ProfileOwners "profile_GEMINIGEN" $repoRoot
    Write-Host "[CLOSED-LOOP] Cleanup complete." -ForegroundColor Yellow

    Write-Host "[CLOSED-LOOP] Retrying full closed-loop in 60 seconds (attempt=$attempt)..." -ForegroundColor Yellow
    Write-Host ""
    Start-Sleep -Seconds 60
  }
}
