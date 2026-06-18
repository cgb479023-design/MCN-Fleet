$edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$profiles = @(
    @{ name = "AskStudio"; url = "https://studio.youtube.com/"; dir = "askstudio" },
    @{ name = "KAREN_AI"; url = "https://studio.youtube.com/"; dir = "karen_ai" },
    @{ name = "Gemini"; url = "https://gemini.google.com/"; dir = "gemini-auth" },
    @{ name = "Arena"; url = "https://arena.ai/"; dir = "arena" }
)

Write-Host "MCN Fleet - Manual Login Repair Tool" -ForegroundColor Cyan
Write-Host "Please ensure you reach the DASHBOARD before closing the browser window." -ForegroundColor Yellow

$baseDir = Join-Path (Get-Location) ".playwright-userData"

foreach ($p in $profiles) {
    $userDataDir = Join-Path $baseDir $p.dir
    Write-Host "`n--- Launching browser for $($p.name) ---" -ForegroundColor Green
    Write-Host "Target URL: $($p.url)"
    
    if (-not (Test-Path $userDataDir)) {
        New-Item -ItemType Directory -Path $userDataDir -Force | Out-Null
    }

    # Launch Edge directly
    # Added --remote-debugging-port=0 to ensure no automation interference
    Start-Process -FilePath $edgePath -ArgumentList "--user-data-dir=`"$userDataDir`"", "--no-first-run", "--remote-debugging-port=0", "`"$($p.url)`"" -Wait
    
    Write-Host "$($p.name) window closed. Session saved." -ForegroundColor Gray
}

Write-Host "`nAll sessions repaired! Please run e2e validation now." -ForegroundColor Cyan
