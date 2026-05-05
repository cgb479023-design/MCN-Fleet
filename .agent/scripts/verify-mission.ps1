# verify-mission.ps1
Write-Host "--- Scanning for Identity Anchors ---"
$paths = @("G:\Sovereign-DCCP-Core\.cursorrules", "G:\Sovereign-DCCP-Core\GitNexus\.cursorrules", "G:\Sovereign-DCCP-Core\CLAUDE.md")
foreach ($p in $paths) {
    if (Test-Path $p) {
        $content = Get-Content $p -Head 1
        Write-Host "✅ Found: $p (Header: $content)"
    } else {
        Write-Host "❌ Missing: $p"
    }
}
