<#
.SYNOPSIS
  RetroBox 8-Bit full offline pack exporter for Windows 11.

.DESCRIPTION
  Pure-ASCII Windows PowerShell 5.1 / 7+ wrapper around scripts/export-full-pack.ts.
  Downloads Emu-Land catalog metadata (Russian descriptions, covers, screenshots, ratings)
  and ROM files directly into a folder on your PC so you can copy it to your Keenetic USB drive.

.EXAMPLE
  .\export-full-pack.ps1
  .\export-full-pack.ps1 -OutDir 'D:\RetroBoxPack' -Platforms 'nes,md,snes' -Mode full
  .\export-full-pack.ps1 -OutDir 'D:\RetroBoxPack' -Platforms 'nes,md' -Mode top_best -MaxPages 3
#>

[CmdletBinding()]
param(
  [string]$OutDir = '',
  [string]$Platforms = '',
  [ValidateSet('', 'top_best', 'full')]
  [string]$Mode = '',
  [int]$MaxPages = -1,
  [int]$MaxGames = 0,
  [switch]$NoRoms,
  [switch]$NoImages,
  [switch]$NoRussian
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js is not installed or not in PATH. Install Node.js LTS from https://nodejs.org/'
}

if (-not (Test-Path (Join-Path $ProjectRoot 'node_modules'))) {
  Write-Host '[INFO] Installing dependencies (npm install)...' -ForegroundColor Yellow
  Push-Location $ProjectRoot
  try {
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
  } finally {
    Pop-Location
  }
}

if (-not $OutDir) {
  $defaultOut = Join-Path $ProjectRoot 'retrobox-pack'
  $reply = Read-Host "Output folder on PC [Enter = $defaultOut]"
  $OutDir = if ($reply.Trim()) { $reply.Trim() } else { $defaultOut }
}

if (-not $Platforms) {
  $reply = Read-Host 'Platforms (nes,md,snes,gb,gbc,gba,sms) [Enter = nes,md,snes]'
  $Platforms = if ($reply.Trim()) { $reply.Trim() } else { 'nes,md,snes' }
}

if (-not $Mode) {
  $reply = Read-Host 'Mode: [1] Popular+Best (fast), [2] Full catalog A-Z (large) [Enter = 1]'
  $Mode = if ($reply.Trim() -eq '2') { 'full' } else { 'top_best' }
}

if ($MaxPages -lt 0) {
  if ($Mode -eq 'full') {
    $reply = Read-Host 'Max pages per section (0 = ALL pages) [Enter = 0]'
    $MaxPages = if ($reply.Trim() -match '^\d+$') { [int]$reply.Trim() } else { 0 }
  } else {
    $reply = Read-Host 'Max pages for Popular/Best (0 = ALL pages) [Enter = 3]'
    $MaxPages = if ($reply.Trim() -match '^\d+$') { [int]$reply.Trim() } else { 3 }
  }
}

$cliArgs = @(
  'tsx',
  'scripts/export-full-pack.ts',
  '--out', $OutDir,
  '--platforms', $Platforms,
  '--mode', $Mode,
  '--max-pages', "$MaxPages",
  '--max-games', "$MaxGames"
)
if ($NoRoms)    { $cliArgs += '--no-roms' }
if ($NoImages)  { $cliArgs += '--no-images' }
if ($NoRussian) { $cliArgs += '--no-rus' }

Push-Location $ProjectRoot
try {
  Write-Host ''
  Write-Host "[RUN] npx $($cliArgs -join ' ')" -ForegroundColor Cyan
  & npx @cliArgs
} finally {
  Pop-Location
}
