$ErrorActionPreference = "Stop"

$timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
$targetDir = "deployment-builds/$timestamp"
$stagingFrontend = "$targetDir/frontend"
$stagingBackend = "$targetDir/backend"

Write-Host "================================================="
Write-Host "  SALON SAAS - PRODUCTION BUILD PACKAGER"
Write-Host "================================================="

# 1. Enforce Production Environment for Frontend
Write-Host "`n[1/5] Verifying Production Environment Configuration..."
$frontendEnvProd = "frontend/.env.production"
if (-not (Test-Path $frontendEnvProd)) {
    throw "Missing frontend/.env.production. Set VITE_API_URL to an absolute approved HTTPS origin before packaging."
    <# DISABLED LEGACY FALLBACK
    @"
# Salon SAAS Frontend — Production Build
VITE_API_URL=/api/v1
"@ | Set-Content -Path $frontendEnvProd -Encoding UTF8
    #>
}

Write-Host "Building Debonair Frontend for Production..."
Set-Location "frontend"
npm run build
Set-Location ".."

# Verify baked API URL in compiled dist bundle
$distJsFiles = Get-ChildItem -Path "frontend/dist/assets/*.js"
$hasProdApiUrl = $false
$apiUrlLine = Get-Content $frontendEnvProd | Where-Object { $_ -match '^\s*VITE_API_URL\s*=' } | Select-Object -First 1
$apiUrl = if ($apiUrlLine) { ($apiUrlLine -split '=', 2)[1].Trim().Trim('"') } else { '' }
$parsedApiUrl = $null
if (-not [Uri]::TryCreate($apiUrl, [UriKind]::Absolute, [ref]$parsedApiUrl) -or $parsedApiUrl.Scheme -notin @('http', 'https')) {
    throw "VITE_API_URL must be an absolute HTTP(S) URL in frontend/.env.production."
}
foreach ($file in $distJsFiles) {
    if (Select-String -Path $file.FullName -Pattern ([regex]::Escape($parsedApiUrl.GetLeftPart([UriPartial]::Authority))) -Quiet) {
        $hasProdApiUrl = $true
        break
    }
}
if (-not $hasProdApiUrl) {
    Write-Error "FATAL: Production build failed security check! '$($parsedApiUrl.GetLeftPart([UriPartial]::Authority))' was NOT found in dist bundles."
    exit 1
}
if ($apiUrl -notmatch '^https://') { throw "Production frontend API must use HTTPS." }
foreach ($file in $distJsFiles) {
    if (Select-String -Path $file.FullName -Pattern 'http://salonapi\.isywarecloud\.com|http://api\.salonsys\.isywarecloud\.com' -Quiet) { throw "Stale HTTP API origin found in $($file.Name)." }
}
Write-Host "Production API URL successfully verified in dist bundle." -ForegroundColor Green

# 2. Setup Staging Directories
Write-Host "`n[2/5] Creating Staging Directories: $targetDir"
New-Item -ItemType Directory -Force -Path $stagingFrontend | Out-Null
New-Item -ItemType Directory -Force -Path $stagingBackend | Out-Null

# 3. Copy Frontend Artifacts
Write-Host "`n[3/5] Staging Frontend Build..."
Copy-Item -Path "frontend/dist/*" -Destination $stagingFrontend -Recurse -Force
if (Test-Path "frontend/public/.htaccess") {
    Copy-Item -Path "frontend/public/.htaccess" -Destination "$stagingFrontend/.htaccess" -Force
}
if (Test-Path "$stagingFrontend/dist") { throw "Nested dist directory detected in frontend staging." }
if (-not (Test-Path "$stagingFrontend/index.html")) { throw "Staged frontend is missing index.html." }
$html = Get-Content "$stagingFrontend/index.html" -Raw
foreach ($asset in [regex]::Matches($html, '(?:src|href)="([^"]+\.(?:js|css))"')) {
    $relative = $asset.Groups[1].Value.TrimStart('/') -replace '/', '\\'
    if (-not (Test-Path (Join-Path $stagingFrontend $relative))) { throw "Missing asset referenced by index.html: $($asset.Groups[1].Value)" }
}

# 4. Copy Backend Artifacts (Strictly Exclude .env, node_modules, tests)
Write-Host "`n[4/5] Staging Backend Production Runtime (No .env, No local credentials, No test scripts)..."
Copy-Item -Path "backend/src" -Destination $stagingBackend -Recurse -Force
Copy-Item -Path "backend/prisma" -Destination $stagingBackend -Recurse -Force
Copy-Item -Path "backend/package.json" -Destination $stagingBackend -Force
Copy-Item -Path "backend/package-lock.json" -Destination $stagingBackend -Force
if (Test-Path "backend/server.js") {
    Copy-Item -Path "backend/server.js" -Destination $stagingBackend -Force
}

# 5. Compress Archives
Write-Host "`n[5/5] Compressing Production Archives..."
$frontendZip = "$targetDir/frontend-build.zip"
$backendZip = "$targetDir/backend-build.zip"

Get-ChildItem -Path $stagingFrontend -Force | Compress-Archive -DestinationPath $frontendZip -Force
Get-ChildItem -Path $stagingBackend -Force | Compress-Archive -DestinationPath $backendZip -Force

# Update distribution zips
Copy-Item -Path $frontendZip -Destination "frontend-build.zip" -Force
Copy-Item -Path $backendZip -Destination "backend-build.zip" -Force

$feSize = (Get-Item $frontendZip).Length / 1MB
$beSize = (Get-Item $backendZip).Length / 1MB

Write-Host "`n================================================="
Write-Host "  BUILD PACKAGED SUCCESSFULLY!"
Write-Host "================================================="
Write-Host "Frontend Build Archive: frontend-build.zip ($([math]::Round($feSize, 2)) MB)"
Write-Host "Backend Build Archive:  backend-build.zip ($([math]::Round($beSize, 2)) MB)"
Write-Host "================================================="
