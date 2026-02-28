param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("start", "stop", "status", "restart")]
  [string]$Action
)

$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$runtimeDir = Join-Path $root ".runtime"
$pidFile = Join-Path $runtimeDir "dev-server.pid"
$outLog = Join-Path $runtimeDir "dev-server.out.log"
$errLog = Join-Path $runtimeDir "dev-server.err.log"
$port = 3001

if (-not (Test-Path $runtimeDir)) {
  New-Item -ItemType Directory -Path $runtimeDir | Out-Null
}

function Get-ServerPid {
  if (-not (Test-Path $pidFile)) {
    return $null
  }
  $raw = Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $raw) { return $null }
  $serverPid = 0
  if ([int]::TryParse($raw, [ref]$serverPid)) { return $serverPid }
  return $null
}

function Is-ProcessAlive([int]$procId) {
  try {
    $null = Get-Process -Id $procId -ErrorAction Stop
    return $true
  } catch {
    return $false
  }
}

function Is-PortListening([int]$listenPort) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $listenPort -State Listen -ErrorAction Stop
    return $conn.Count -gt 0
  } catch {
    return $false
  }
}

function Start-DevServer {
  $existingPid = Get-ServerPid
  if ($existingPid -and (Is-ProcessAlive $existingPid)) {
    Write-Host "dev-server already running. PID=$existingPid"
    return
  }

  if (Test-Path $pidFile) {
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }

  $proc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList @("run", "dev") `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $outLog `
    -RedirectStandardError $errLog `
    -PassThru

  Set-Content -Path $pidFile -Value $proc.Id

  $ok = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    if (Is-PortListening $port) {
      $ok = $true
      break
    }
  }

  if ($ok) {
    Write-Host "dev-server started. PID=$($proc.Id), URL=http://127.0.0.1:$port"
  } else {
    Write-Host "dev-server started but port $port is not listening yet. Check logs:"
    Write-Host "  $outLog"
    Write-Host "  $errLog"
  }
}

function Stop-DevServer {
  $existingPid = Get-ServerPid
  if (-not $existingPid) {
    Write-Host "dev-server is not running (no pid file)."
    return
  }

  if (Is-ProcessAlive $existingPid) {
    Stop-Process -Id $existingPid -Force -ErrorAction SilentlyContinue
    Write-Host "dev-server stopped. PID=$existingPid"
  } else {
    Write-Host "stale pid file found. cleaned."
  }

  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

function Show-Status {
  $existingPid = Get-ServerPid
  $alive = $false
  if ($existingPid) {
    $alive = Is-ProcessAlive $existingPid
  }
  $listening = Is-PortListening $port
  $pidLabel = "none"
  if ($existingPid) { $pidLabel = [string]$existingPid }

  Write-Host ("pid_file: " + (Test-Path $pidFile))
  Write-Host ("pid: " + $pidLabel)
  Write-Host ("process_alive: " + $alive)
  Write-Host ("port_" + $port + "_listening: " + $listening)
  if ($listening) {
    Write-Host "url: http://127.0.0.1:$port"
  }
}

switch ($Action) {
  "start" { Start-DevServer }
  "stop" { Stop-DevServer }
  "status" { Show-Status }
  "restart" {
    Stop-DevServer
    Start-DevServer
  }
}
