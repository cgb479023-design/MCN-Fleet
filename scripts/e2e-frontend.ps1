param(
  [string]$Project = "msedge",
  [string]$Spec = "tests/e2e/frontend.spec.ts"
)

$ErrorActionPreference = "Stop"

$env:PORT = if ($env:PORT) { $env:PORT } else { "3001" }
$env:E2E_BASE_URL = if ($env:E2E_BASE_URL) { $env:E2E_BASE_URL } else { "http://127.0.0.1:$($env:PORT)" }

function Wait-Health {
  for ($i = 0; $i -lt 45; $i++) {
    try {
      $resp = Invoke-RestMethod -Method Get -Uri "$($env:E2E_BASE_URL)/api/health" -TimeoutSec 5
      if ($resp.status -eq "ok") {
        return
      }
    } catch {
      Start-Sleep -Seconds 2
    }
  }

  throw "Health endpoint did not become ready at $($env:E2E_BASE_URL)."
}

try {
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 start
  Wait-Health
  npx playwright test $Spec --project=$Project
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
} finally {
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-server.ps1 stop
}
