# verify-plugins.ps1
# 🦅 Antigravity Alpha Awakened Plugin Persistence

$extensionName = "openai.chatgpt"
$extensionsDir = [System.Environment]::ExpandEnvironmentVariables("%USERPROFILE%\.vscode-insiders\extensions")
$codeInsidersPath = "f:\Microsoft VS Code Insiders\bin\code-insiders.cmd"

Write-Host "--- Scanning for $extensionName ---"

# Check if extension folder exists (glob match for version)
$found = Get-ChildItem -Path $extensionsDir -Filter "$extensionName-*" -Directory -ErrorAction SilentlyContinue

if ($found) {
    Write-Host "✅ Extension $extensionName is present: $($found.Name)"
} else {
    Write-Host "❌ Extension $extensionName is MISSING."
    if (Test-Path $codeInsidersPath) {
        Write-Host "🔄 Re-triggering installation..."
        & $codeInsidersPath --install-extension $extensionName
    } else {
        Write-Host "🚨 ERROR: code-insiders.cmd not found at $codeInsidersPath"
    }
}
