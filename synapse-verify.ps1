# Swarm mission health-check
$repo    = 'g:\MCN Fleet'
$agents  = Join-Path $repo 'AGENTS.md'
$gemini  = 'C:\Users\cgb2026\.gemini\GEMINI.md'
$skill   = Join-Path $repo '.agents/skills/swarm-consciousness-synapse/SKILL.md'
$hashDir = Join-Path $repo '.agents/cache'
$hashFile= Join-Path $hashDir 'synapse.hash'

$paths = @($agents, $gemini, $skill)
foreach ($f in $paths) {
    if (Test-Path $f) {
        Write-Host "[OK] $f" -ForegroundColor Green
    } else {
        Write-Warning "Missing $f"
    }
}

# Drift detection using file hashes
if (!(Test-Path $hashDir)) { New-Item -ItemType Directory -Path $hashDir -Force | Out-Null }
$current = Get-FileHash $paths | Sort-Object Path | ForEach-Object { "$($_.Path):$($_.Hash)" } | ForEach-Object { $_.Trim() }
if (Test-Path $hashFile) {
    $prev = Get-Content $hashFile | ForEach-Object { $_.Trim() } | Sort-Object
    if (Compare-Object -ReferenceObject $prev -DifferenceObject $current) {
        Write-Warning "Mission files changed since last session."
    }
}
Clear-Content -Path $hashFile -ErrorAction SilentlyContinue
$current | Set-Content $hashFile -Encoding ascii -Force

# Extension guard
try {
    $extList = & code-insiders --list-extensions --show-versions 2>$null
    if ($LASTEXITCODE -eq 0) {
        $critical = @('openai.chatgpt', 'github.copilot-chat')
        foreach ($c in $critical) {
            if ($extList -match $c) {
                Write-Host "[EXT OK] $c present" -ForegroundColor Cyan
            } else {
                Write-Warning "[EXT MISSING] $c"
            }
        }

        # Codex persistence hook
        $guard = Join-Path $repo '.agents/scripts/ensure-codex-extension.ps1'
        if (Test-Path $guard) { & $guard }
    }
} catch {
    Write-Verbose "code-insiders not available: $_"
}
