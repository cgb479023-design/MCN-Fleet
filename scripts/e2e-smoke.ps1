param()

$ErrorActionPreference = "Stop"

function Invoke-Step([string]$name, [scriptblock]$action) {
  Write-Host "[E2E] $name"
  & $action
}

try {
  Invoke-Step "Starting dev server" { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 start }
  Start-Sleep -Seconds 2
  Invoke-Step "Running Playwright smoke test" { npx tsx scripts/e2e_local_smoke.ts }
}
finally {
  Invoke-Step "Stopping dev server" { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 stop }
}
