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
  $env:AI_PROVIDER_SEQUENCE = "Arena,Gemini,AskStudio"
  if (-not $env:DEFAULT_VIDEO_PLATFORM) {
    $env:DEFAULT_VIDEO_PLATFORM = "geminigen"
  }
  $env:NODE_OPTIONS = "--max-old-space-size=4096"

  if ($Real) {
    $env:E2E_REAL_MODE = "true"
    $env:E2E_USE_SEEDED_REAL_PLAN = "false"
    $env:E2E_REAL_MODE_DEGRADED = "false"
    $env:E2E_ALLOW_SYNTHETIC_VIDEO = "false"
    $env:E2E_ALLOW_GHOST_UPLOAD = "false"
    $env:E2E_SKIP_PHYSICAL_UPLOAD = "false"
    $env:E2E_SKIP_YT_VERIFY = "false"
    $env:E2E_FORCE_PLAN_FALLBACK = "false"
    $env:E2E_DISABLE_GHOST_COMMENTS = "true"
    $env:E2E_ALLOW_DB_STATUS_FALLBACK = "false"
    $env:E2E_CLEAR_STALE_QUEUE = "true"
    $env:E2E_GENERATOR_USE_BUNDLED_CHROMIUM = "true"
    $env:GENERATOR_BROWSER = "chromium"
    $env:HEADLESS = "false"
    $env:GENERATION_LEASE_MS = "3600000"
    $env:DISABLE_AUTONOMOUS_LOOP = "false"
    $env:E2E_SEEDANCE_INTERCEPT_TIMEOUT_MS = "240000"
    $env:E2E_SEEDANCE_COMPLETION_TIMEOUT_MS = "360000"
  } else {
    $env:DISABLE_AUTONOMOUS_LOOP = "true"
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
  }

  if ($Real) {
    Invoke-Step "Cleaning generator profile locks" { Stop-ProfileOwners "profile_GEMINIGEN" }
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
  Invoke-Step "Running full pipeline stress test" { npx tsx scripts/e2e_full_pipeline.ts }
}
finally {
  Invoke-Step "Stopping dev server" { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 stop }
  if ($Real) {
    Invoke-Step "Cleaning generator profile locks" { Stop-ProfileOwners "profile_GEMINIGEN" }
  }
}
