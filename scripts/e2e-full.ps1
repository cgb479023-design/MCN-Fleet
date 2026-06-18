param(
  [switch]$Real
)

$ErrorActionPreference = "Stop"

function Invoke-Step([string]$name, [scriptblock]$action) {
  Write-Host "[E2E-FULL] $name"
  & $action
  if ($LASTEXITCODE -ne $null -and $LASTEXITCODE -ne 0) {
    throw "[E2E-FULL] Step failed: $name (exit=$LASTEXITCODE)"
  }
}

function Stop-ProfileOwners([string]$profileName) {
  $profilePath = Join-Path (Resolve-Path ".") ".playwright-fleet\$profileName"
  $escaped = $profilePath.Replace('\', '\\')
  $owners = Get-CimInstance Win32_Process |
    Where-Object {
      $_.Name -match '^(chrome|msedge)\.exe$' -and
      ($_.CommandLine -like "*$profilePath*" -or $_.CommandLine -match [regex]::Escape($profilePath) -or $_.CommandLine -match [regex]::Escape($escaped))
    }

  foreach ($owner in $owners) {
    Stop-Process -Id $owner.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "[E2E-FULL] stopped stale browser profile owner PID=$($owner.ProcessId) profile=$profileName"
  }
}

try {
  $targetPort = "3101"
  $env:PORT = $targetPort
  $env:E2E_BASE_URL = "http://127.0.0.1:$targetPort"
  $env:AI_PROVIDER_SEQUENCE = "AskStudio"
  if (-not $env:DEFAULT_VIDEO_PLATFORM) {
    $env:DEFAULT_VIDEO_PLATFORM = "geminigen"
  }
  $env:NODE_OPTIONS = "--max-old-space-size=1536"

  if ($Real) {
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
    $env:HEADLESS = "true"
    $env:YOUTUBE_UPLOAD_HEADLESS = "false"
    $env:E2E_GEMINIGEN_COMPLETION_TIMEOUT_MS = "1800000"
    $env:E2E_GEMINIGEN_INTERCEPT_TIMEOUT_MS = "600000"
    $env:E2E_GEMINIGEN_FETCH_TIMEOUT_MS = "60000"
    $env:GENERATION_LEASE_MS = "3600000"
    $env:DISABLE_AUTONOMOUS_LOOP = "false"
    $env:E2E_SEEDANCE_INTERCEPT_TIMEOUT_MS = "240000"
    $env:E2E_SEEDANCE_COMPLETION_TIMEOUT_MS = "360000"
    $env:STRICT_REAL_AUTH_BLOCKING = "true"
    $env:STRICT_REAL_AUTH_TIMEOUT_MS = "0"
  } else {
    $env:DISABLE_AUTONOMOUS_LOOP = "false"
    $env:E2E_REAL_MODE = "false"
    $env:E2E_REAL_MODE_DEGRADED = "false"
    $env:E2E_USE_SEEDED_REAL_PLAN = "false"
    $env:E2E_ALLOW_SYNTHETIC_VIDEO = "true"
    $env:E2E_ALLOW_GHOST_UPLOAD = "false"
    $env:E2E_SKIP_PHYSICAL_UPLOAD = "true"
    $env:E2E_SKIP_YT_VERIFY = "true"
    $env:E2E_FORCE_PLAN_FALLBACK = "true"
    $env:E2E_DISABLE_GHOST_COMMENTS = "true"
    $env:E2E_ALLOW_DB_STATUS_FALLBACK = "true"
    $env:ALLOW_AI_PROVIDER_FALLBACK_RESPONSE = "true"
  }

  if ($Real) {
    Invoke-Step "Cleaning generator profile locks" {
      Stop-ProfileOwners "profile_GeminiGen_GEMINIGEN"
      Stop-ProfileOwners "profile_GEMINIGEN"
    }
    Invoke-Step "Pre-clearing stale active queue" { npx tsx scripts/clear_e2e_active_queue.ts }
  }
  Invoke-Step "Starting dev server" { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 start }
  Invoke-Step "Waiting for health endpoint" {
    $ok = $false
    for ($i = 0; $i -lt 30; $i++) {
      try {
        $resp = Invoke-RestMethod -Method Get -Uri "$($env:E2E_BASE_URL)/api/health" -TimeoutSec 5
        if ($resp.status -eq "ok") {
          $ok = $true
          break
        }
      } catch {
        Start-Sleep -Seconds 2
      }
    }
    if (-not $ok) {
      throw "Health endpoint did not become ready in time."
    }
  }
  $attempt = 0
  while ($true) {
    $attempt += 1
    Write-Host "[E2E-FULL] Running full pipeline stress test (attempt=$attempt)"
    & npx tsx scripts/e2e_full_pipeline.ts
    $code = $LASTEXITCODE
    if ($code -eq $null -or $code -eq 0) {
      break
    }
    Write-Host "[E2E-FULL] Full pipeline failed (exit=$code). Retrying in 60 seconds..."
    Start-Sleep -Seconds 60
  }
}
finally {
  Invoke-Step "Stopping dev server" { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 stop }
  if ($Real) {
    Invoke-Step "Cleaning generator profile locks" {
      Stop-ProfileOwners "profile_GeminiGen_GEMINIGEN"
      Stop-ProfileOwners "profile_GEMINIGEN"
    }
  }
}
