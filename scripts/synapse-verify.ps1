# ⚓ Synapse Verify - System Integrity Audit (Neutralized DNA)

$TargetFiles = @(
    "g:\MCN Fleet\.cursorrules",
    "g:\MCN Fleet\AGENTS.md",
    "g:\MCN Fleet\Constitution.md",
    "g:\MCN Fleet\SYSTEM_CORE_ARCHITECTURE_SPEC.md",
    "C:\Users\cgb2026\.gemini\GEMINI.md"
)

$NeutralizedKeywords = @("ASO", "Autonomous System Optimizer", "RCRP", "Root-Cause Resolution")

Write-Host "`n[SENSE] Auditing System Alignment (Neutralized DNA)..." -ForegroundColor Cyan

foreach ($File in $TargetFiles) {
    if (Test-Path $File) {
        $Content = Get-Content $File -Raw
        $Valid = $true
        foreach ($Word in $NeutralizedKeywords) {
            if ($Content -notmatch [regex]::Escape($Word)) {
                Write-Host "[DIAGNOSE] Missing alignment keyword '$Word' in $File" -ForegroundColor Yellow
                $Valid = $false
            }
        }
        if ($Valid) {
            Write-Host "[ACT] Alignment Intact: $(Split-Path $File -Leaf)" -ForegroundColor Green
        } else {
            Write-Host "[HEAL] Metadata Re-alignment Recommended for $File" -ForegroundColor Red
        }
    } else {
        Write-Host "[DIAGNOSE] MISSING ANCHOR FILE: $File" -ForegroundColor Red
    }
}

Write-Host "`n[SYSTEM RESONANCE] Audit Complete.`n" -ForegroundColor Cyan
