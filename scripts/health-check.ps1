param(
  [string]$BaseUrl = "http://127.0.0.1:3001",
  [int]$TimeoutSec = 8
)

$ErrorActionPreference = "Stop"

$healthUrl = "$($BaseUrl.TrimEnd('/'))/api/health"

try {
  $resp = Invoke-RestMethod -Method Get -Uri $healthUrl -TimeoutSec $TimeoutSec
} catch {
  Write-Host "health_check: FAIL"
  Write-Host "url: $healthUrl"
  Write-Host "error: $($_.Exception.Message)"
  exit 1
}

if ($resp.status -eq "ok") {
  Write-Host "health_check: PASS"
  Write-Host "url: $healthUrl"
  Write-Host "service: $($resp.service)"
  Write-Host "port: $($resp.port)"
  Write-Host "uptimeSec: $($resp.uptimeSec)"
  Write-Host "timestamp: $($resp.timestamp)"
  exit 0
}

Write-Host "health_check: FAIL"
Write-Host "url: $healthUrl"
Write-Host "payload: $($resp | ConvertTo-Json -Compress)"
exit 1
