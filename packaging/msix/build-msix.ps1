param(
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$MsixDir = $PSScriptRoot
$ManifestPath = Join-Path $MsixDir "Package.appxmanifest"
$AssetsDir = Join-Path $MsixDir "Assets"
$StageDir = Join-Path $MsixDir "stage"
$OutDir = Join-Path $MsixDir "out"

$WinApp = Join-Path $env:LOCALAPPDATA "Microsoft\WindowsApps\winapp.exe"
if (-not (Test-Path $WinApp)) {
  $cmd = Get-Command winapp -ErrorAction SilentlyContinue
  if ($cmd) { $WinApp = $cmd.Source }
}
if (-not (Test-Path $WinApp)) {
  throw "winapp.exe not found. Install via: winget install Microsoft.winappcli --source winget"
}

# Read version from src-tauri/tauri.conf.json and sync 4-part version (x.y.z.0)
$tauriConfPath = Join-Path $RepoRoot "src-tauri\tauri.conf.json"
$tauriConf = Get-Content $tauriConfPath -Raw | ConvertFrom-Json
$baseVer = $tauriConf.version
$msixVer = "$baseVer.0"

$manifestText = Get-Content $ManifestPath -Raw
$updatedManifest = [regex]::Replace($manifestText, '(?<=\s)Version="[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+"', "Version=`"$msixVer`"")
Set-Content -Path $ManifestPath -Value $updatedManifest -Encoding UTF8 -NoNewline

Write-Host "[1/4] Synced Package.appxmanifest Version -> $msixVer"

# Build release binary
if (-not $SkipBuild) {
  Write-Host "[2/4] Building GalleryPC release binary (npx.cmd tauri build --no-bundle)..."
  Push-Location $RepoRoot
  try {
    & npx.cmd tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) {
      throw "tauri build --no-bundle failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
} else {
  Write-Host "[2/4] Skipping Tauri build (-SkipBuild)."
}

$exePath = Join-Path $RepoRoot "src-tauri\target\release\gallery-pc.exe"
if (-not (Test-Path $exePath)) {
  throw "Release binary not found at $exePath"
}

# Stage files for MSIX
Write-Host "[3/4] Staging MSIX layout..."
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Path $StageDir -Force | Out-Null
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

Copy-Item $exePath -Destination (Join-Path $StageDir "gallery-pc.exe") -Force
Copy-Item $ManifestPath -Destination (Join-Path $StageDir "Package.appxmanifest") -Force
Copy-Item $AssetsDir -Destination (Join-Path $StageDir "Assets") -Recurse -Force

# Package unsigned MSIX for Microsoft Store submission
$outFile = Join-Path $OutDir "GalleryPC_${msixVer}_x64.msix"
if (Test-Path $outFile) { Remove-Item $outFile -Force }

Write-Host "[4/4] Packaging unsigned Store MSIX -> $outFile"
& $WinApp package $StageDir --manifest (Join-Path $StageDir "Package.appxmanifest") --no-sign --output $outFile
if ($LASTEXITCODE -ne 0) {
  throw "winapp package failed with exit code $LASTEXITCODE"
}

$item = Get-Item $outFile
$sizeMb = [Math]::Round($item.Length / 1MB, 2)
Write-Host "Done! MSIX ready for Microsoft Store: $($item.FullName) ($sizeMb MB)"
