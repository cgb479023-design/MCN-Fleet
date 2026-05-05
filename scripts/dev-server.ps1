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
$packageJsonPath = Join-Path $root "package.json"
$port = 3001
if ($env:PORT) {
  $parsedPort = 0
  if ([int]::TryParse($env:PORT, [ref]$parsedPort) -and $parsedPort -gt 0) {
    $port = $parsedPort
  }
}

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
    return @($conn).Count -gt 0
  } catch {
    return $false
  }
}

function Get-ListeningPids([int]$listenPort) {
  try {
    $conns = Get-NetTCPConnection -LocalPort $listenPort -State Listen -ErrorAction Stop
    if (-not $conns) { return @() }
    return $conns | Select-Object -ExpandProperty OwningProcess -Unique
  } catch {
    return @()
  }
}

function Is-Healthy([int]$listenPort) {
  try {
    $resp = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$listenPort/api/health" -TimeoutSec 2
    return ($resp.status -eq "ok" -and $resp.service -eq "mcn-fleet")
  } catch {
    return $false
  }
}

function Get-DescendantPids([int]$rootPid) {
  $all = @{}
  $frontier = @($rootPid)

  while ($frontier.Count -gt 0) {
    $next = @()
    foreach ($procPid in $frontier) {
      try {
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $procPid" -ErrorAction Stop
      } catch {
        $children = @()
      }
      foreach ($child in $children) {
        $childPid = [int]$child.ProcessId
        if (-not $all.ContainsKey($childPid)) {
          $all[$childPid] = $true
          $next += $childPid
        }
      }
    }
    $frontier = $next
  }

  return $all.Keys
}

function Resolve-ServerPid([int]$launcherPid, [int]$listenPort) {
  $owners = Get-ListeningPids $listenPort
  if ($owners.Count -eq 0) {
    return $launcherPid
  }

  $descendants = Get-DescendantPids $launcherPid
  $descSet = @{}
  foreach ($d in $descendants) { $descSet[[int]$d] = $true }

  foreach ($ownerPid in $owners) {
    if ($descSet.ContainsKey([int]$ownerPid)) {
      return [int]$ownerPid
    }
  }

  foreach ($ownerPid in $owners) {
    try {
      $p = Get-Process -Id $ownerPid -ErrorAction Stop
      if ($p.ProcessName -in @("node", "npm")) {
        return [int]$ownerPid
      }
    } catch {
      # ignore
    }
  }

  return [int]$owners[0]
}

function Resolve-DevCommand {
  if (Test-Path $packageJsonPath) {
    return @{
      FilePath = "npm.cmd"
      Arguments = @("run", "dev")
      Description = "npm run dev"
    }
  }

  return @{
    FilePath = "npx.cmd"
    Arguments = @("tsx", "server/index.ts")
    Description = "npx tsx server/index.ts"
  }
}

function Start-DevServer {
  $existingPid = Get-ServerPid
  $ownersBefore = Get-ListeningPids $port

  if ($existingPid -and (Is-ProcessAlive $existingPid) -and (Is-PortListening $port) -and (Is-Healthy $port)) {
    Write-Host "dev-server already running. PID=$existingPid"
    return
  }

  if ($ownersBefore.Count -gt 0) {
    foreach ($ownerPid in $ownersBefore) {
      try {
        $ownerProc = Get-Process -Id $ownerPid -ErrorAction Stop
      } catch {
        continue
      }
      if ($ownerProc.ProcessName -in @("node", "npm")) {
        Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
        Write-Host "pre-start cleanup: stopped port owner PID=$ownerPid"
      }
    }
  }

  if ($existingPid -and (Is-ProcessAlive $existingPid)) {
    Stop-Process -Id $existingPid -Force -ErrorAction SilentlyContinue
  }

  if (Test-Path $pidFile) {
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }

  $devCommand = Resolve-DevCommand
  Write-Host ("starting dev server with: " + $devCommand.Description)

  $proc = Start-Process -FilePath $devCommand.FilePath `
    -ArgumentList $devCommand.Arguments `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput $outLog `
    -RedirectStandardError $errLog `
    -PassThru

  Set-Content -Path $pidFile -Value $proc.Id

  $ok = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 1000
    try {
      $health = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 2
      if ($health.status -eq "ok") {
        $ok = $true
        break
      }
    } catch {
      # keep probing until timeout
    }
  }

  if ($ok) {
    $serverPid = Resolve-ServerPid -launcherPid $proc.Id -listenPort $port
    Set-Content -Path $pidFile -Value $serverPid
    Write-Host "dev-server started. PID=$serverPid, URL=http://127.0.0.1:$port"
  } else {
    Write-Host "dev-server started, but health probe not ready yet. Check logs:"
    Write-Host "  $outLog"
    Write-Host "  $errLog"
    Write-Host "continuing; caller should run explicit health check."
  }
}

function Stop-DevServer {
  $hadPidFile = Test-Path $pidFile
  $existingPid = Get-ServerPid
  if (-not $hadPidFile) {
    Write-Host "dev-server is not running (no pid file)."
    return
  }

  if ($existingPid -and (Is-ProcessAlive $existingPid)) {
    Stop-Process -Id $existingPid -Force -ErrorAction SilentlyContinue
    Write-Host "dev-server stopped. PID=$existingPid"
  } elseif ($existingPid) {
    Write-Host "stale pid file found. attempting port-based cleanup..."
  }

  $owners = Get-ListeningPids $port
  if ($owners.Count -gt 0) {
    foreach ($ownerPid in $owners) {
      try {
        $ownerProc = Get-Process -Id $ownerPid -ErrorAction Stop
      } catch {
        continue
      }

      if ($existingPid -and $ownerPid -eq $existingPid) {
        continue
      }
      if ($ownerProc.ProcessName -in @("node", "npm")) {
        Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
        Write-Host "dev-server port owner stopped. PID=$ownerPid"
      }
    }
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
  $listeningPids = Get-ListeningPids $port
  $pidLabel = "none"
  if ($existingPid) { $pidLabel = [string]$existingPid }

  Write-Host ("pid_file: " + (Test-Path $pidFile))
  Write-Host ("pid: " + $pidLabel)
  Write-Host ("process_alive: " + $alive)
  Write-Host ("port_" + $port + "_listening: " + $listening)
  Write-Host ("listening_pids: " + ($(if ($listeningPids.Count -gt 0) { $listeningPids -join "," } else { "none" })))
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
