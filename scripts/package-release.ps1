#requires -Version 5.1
<#
  Assemble the MONOCHORD ST-1 deliverable folder and zip archive.

    release\MONOCHORD-ST1\
      MONOCHORD-ST1.html   single-file page for direct opening on a phone
      web\                 full PWA production build (deploy to HTTPS)
      source\              complete source code (without node_modules / dist)
      README.txt           quick-start notes (Chinese, from scripts\README-release.txt)

    release\MONOCHORD-ST1.zip

  Prerequisites: run `npm run build:single` first (builds dist/ + the single HTML).
  This script is intentionally ASCII-only; Chinese text lives in README-release.txt
  and is converted to UTF-8 with BOM for Notepad on Windows.
#>
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$releaseDir = Join-Path $root 'release\MONOCHORD-ST1'
$singleHtml = Join-Path $releaseDir 'MONOCHORD-ST1.html'
$distDir = Join-Path $root 'dist'
$zipPath = Join-Path $root 'release\MONOCHORD-ST1.zip'
$readmeTemplate = Join-Path $PSScriptRoot 'README-release.txt'

if (-not (Test-Path $singleHtml)) {
  throw "Missing $singleHtml. Run 'npm run build:single' first."
}
if (-not (Test-Path (Join-Path $distDir 'index.html'))) {
  throw "Missing $distDir. Run 'npm run build' first."
}
if (-not (Test-Path $readmeTemplate)) {
  throw "Missing template $readmeTemplate."
}

# Keep the single HTML at the root of the folder; rebuild the other payloads.
foreach ($sub in @('web', 'source')) {
  $target = Join-Path $releaseDir $sub
  if (Test-Path $target) { Remove-Item $target -Recurse -Force }
}

# ---- web/ : full PWA static build -----------------------------------------
Copy-Item $distDir (Join-Path $releaseDir 'web') -Recurse -Force

# ---- source/ : complete source tree ---------------------------------------
$sourceDir = Join-Path $releaseDir 'source'
New-Item -ItemType Directory -Path $sourceDir -Force | Out-Null
foreach ($dir in @('src', 'public', 'scripts')) {
  Copy-Item (Join-Path $root $dir) (Join-Path $sourceDir $dir) -Recurse -Force
}
foreach ($file in @(
    'index.html', 'package.json', 'package-lock.json', 'README.md', '.gitignore',
    'vite.config.ts', 'vitest.config.ts', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json'
  )) {
  $from = Join-Path $root $file
  if (Test-Path $from) { Copy-Item $from (Join-Path $sourceDir $file) -Force }
}

# ---- README.txt (UTF-8 with BOM) -------------------------------------------
$readmeText = [System.IO.File]::ReadAllText($readmeTemplate, [System.Text.Encoding]::UTF8)
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllText((Join-Path $releaseDir 'README.txt'), $readmeText, $utf8Bom)

# ---- Zip -------------------------------------------------------------------
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $releaseDir -DestinationPath $zipPath -CompressionLevel Optimal

# ---- Report ----------------------------------------------------------------
$files = Get-ChildItem $releaseDir -Recurse -File
$total = ($files | Measure-Object -Property Length -Sum).Sum
$zipLen = (Get-Item $zipPath).Length
Write-Host ("[package-release] Folder : {0}  ({1:N0} KiB in {2} files)" -f $releaseDir, ($total / 1KB), $files.Count)
Write-Host ("[package-release] Single : {0}  ({1:N0} KiB)" -f $singleHtml, ((Get-Item $singleHtml).Length / 1KB))
Write-Host ("[package-release] Zip    : {0}  ({1:N0} KiB)" -f $zipPath, ($zipLen / 1KB))
