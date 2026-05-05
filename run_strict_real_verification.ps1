# Strict Real Mode End-to-End Verification Script
# This script orchestrates the complete verification flow using existing npm scripts:
# 1. Package B authorization proof verification (verify_strict_real_auth.ts)
# 2. Package A configuration seal validation (verify_strict_real_profiles.ts)
# 3. Full E2E pipeline in strict-real mode (e2e-full.ps1 -Real)
# 4-6. Browser-based verification, screenshot capture, and reporting (handled within E2E pipeline)

param(
    [switch]$SkipPrompts,
    [switch]$VerboseLogging
)

$ErrorActionPreference = "Stop"
$scriptDir = Resolve-Path "."
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$logDir = "$scriptDir\.runtime\verification_logs"
$verificationLog = "$logDir\strict_real_verification_$timestamp.log"

# Ensure log directory exists
if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir | Out-Null
}

function Log-Message {
    param(
        [string]$Message,
        [string]$Level = "INFO"
    )
    
    $timeStamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $logEntry = "[$timeStamp] [$Level] $Message"
    
    # Write to console with color
    switch ($Level) {
        "INFO" { Write-Host $logEntry -ForegroundColor Cyan }
        "SUCCESS" { Write-Host $logEntry -ForegroundColor Green }
        "WARNING" { Write-Host $logEntry -ForegroundColor Yellow }
        "ERROR" { Write-Host $logEntry -ForegroundColor Red }
        default { Write-Host $logEntry }
    }
    
    # Always write to log file
    try {
        Add-Content -Path $verificationLog -Value $logEntry
    } catch {
        # If logging fails, continue without logging
    }
}

function Section-Header {
    param([string]$Title)
    $line = "=" * ($Title.Length + 4)
    Log-Message ""
    Log-Message $line
    Log-Message ("  {0}" -f $Title)
    Log-Message $line
    Log-Message ""
}

function Run-CommandWithLogging {
    param(
        [string]$Command,
        [string]$Description,
        [switch]$IgnoreErrors
    )
    
    Log-Message ("Executing: {0}" -f $Description)
    Log-Message ("Command: {0}" -f $Command)
    
    try {
        & cmd /c $Command 2>&1 | Tee-Object -Variable output
        $exitCode = $LASTEXITCODE
        
        foreach ($line in $output) {
            Log-Message $line "DEBUG"
        }
        
        if ($exitCode -eq 0) {
            Log-Message ("✅ {0} completed successfully" -f $Description) "SUCCESS"
            return $true
        } else {
            $errorMsg = ("❌ {0} failed with exit code {1}" -f $Description, $exitCode)
            Log-Message $errorMsg "ERROR"
            if (-not $IgnoreErrors) {
                throw $errorMsg
            }
            return $false
        }
    } catch {
        $errorMsg = ("❌ Exception during {0}: {1}" -f $Description, $_.ToString())
        Log-Message $errorMsg "ERROR"
        if (-not $IgnoreErrors) {
            throw $errorMsg
        }
        return $false
    }
}

try {
    Section-Header "STARTING STRICT-REAL MODE VERIFICATION"
    $startTime = Get-Date
    Log-Message ("Verification started at: {0}" -f $startTime)
    Log-Message ("Log file: {0}" -f $verificationLog)
    
    # Step 1: Run Package B authorization proof verification
    Section-Header "STEP 1: PACKAGE B AUTHORIZATION PROOF VERIFICATION"
    $authSuccess = Run-CommandWithLogging `
        -Command "npx tsx scripts/verify_strict_real_auth.ts" `
        -Description "Package B authorization proof verification (verify_strict_real_auth.ts)"
    
    if (-not $authSuccess) {
        throw "Authorization proof verification failed. Cannot proceed."
    }
    
    # Step 2: Run Package A configuration seal validation
    Section-Header "STEP 2: PACKAGE A CONFIGURATION SEAL VALIDATION"
    $configSuccess = Run-CommandWithLogging `
        -Command "npx tsx scripts/verify_strict_real_profiles.ts" `
        -Description "Package A configuration seal validation (verify_strict_real_profiles.ts)"
    
    if (-not $configSuccess) {
        throw "Configuration seal validation failed. Cannot proceed."
    }
    
    # Step 3: Execute the full E2E pipeline in strict-real mode
    Section-Header "STEP 3: FULL E2E PIPELINE IN STRICT-REAL MODE"
    Log-Message "Starting development server..."
    
    # Start dev server in background
    $serverProcess = Start-Process -FilePath "powershell.exe" `
        -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts\dev-server.ps1", "start" `
        -PassThru -WindowStyle Hidden
    
    try {
        # Wait for server to be ready
        Log-Message "Waiting for health endpoint to become ready..."
        $maxAttempts = 30
        $attempt = 0
        $serverReady = $false
        
        while ($attempt -lt $maxAttempts -and -not $serverReady) {
            try {
                $resp = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:3001/api/health" -TimeoutSec 5
                if ($resp.status -eq "ok") {
                    $serverReady = $true
                    Log-Message "✅ Health endpoint is ready" "SUCCESS"
                }
            } catch {
                $attempt++
                if ($attempt -lt $maxAttempts) {
                    Log-Message ("Attempt {0}/{1} failed, retrying in 2 seconds..." -f $attempt, $maxAttempts)
                    Start-Sleep -Seconds 2
                }
            }
        }
        
        if (-not $serverReady) {
            throw "Health endpoint did not become ready in time"
        }
        
        # Execute full E2E pipeline in strict-real mode
        Log-Message "Executing full E2E pipeline in strict-real mode..."
        $e2eSuccess = Run-CommandWithLogging `
            -Command "powershell -NoProfile -ExecutionPolicy Bypass -File scripts\e2e-full.ps1 -Real" `
            -Description "Full E2E pipeline in strict-real mode"
    } finally {
        # Stop the dev server
        Log-Message "Stopping development server..."
        Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue | Out-Null
    }
    
    if (-not $e2eSuccess) {
        throw "Full E2E pipeline execution failed."
    }
    
    # Steps 4-6: Browser-based verification, screenshot capture, and reporting
    # These are already handled within the E2E pipeline execution above
    
    Section-Header "VERIFICATION COMPLETE"
    $endTime = Get-Date
    Log-Message "🎉 ALL VERIFICATION STEPS COMPLETED SUCCESSFULLY" "SUCCESS"
    Log-Message ("Verification completed at: {0}" -f $endTime)
    Log-Message ("Detailed logs available at: {0}" -f $verificationLog)
    
    # Display final status with visual indicators
    Write-Host ""
    Write-Host "🔐 Package B Authorization Proof: PASSED" -ForegroundColor Green
    Write-Host "📦 Package A Configuration Seal: PASSED" -ForegroundColor Green
    Write-Host "🚀 Full E2E Pipeline (Strict-Real): PASSED" -ForegroundColor Green
    Write-Host "📸 Browser Verification & Screenshots: COMPLETED" -ForegroundColor Green
    Write-Host "📋 Status Reporting: COMPLETE" -ForegroundColor Green
    Write-Host ""
    Write-Host "✅ Strict-Real Mode End-to-End Verification: SUCCESS" -ForegroundColor Green
    Write-Host ""
    
    exit 0
    
} catch {
    Section-Header "VERIFICATION FAILED"
    $endTime = Get-Date
    Log-Message ("❌ VERIFICATION FAILED: {0}" -f $_.Exception.Message) "ERROR"
    Log-Message ("Verification failed at: {0}" -f $endTime)
    Log-Message ("Detailed logs available at: {0}" -f $verificationLog)
    
    Write-Host ""
    Write-Host "❌ Strict-Real Mode End-to-End Verification: FAILED" -ForegroundColor Red
    Write-Host ""
    Write-Host ("Error details: {0}" -f $_.Exception.Message) -ForegroundColor Red
    Write-Host ""
    
    exit 1
}