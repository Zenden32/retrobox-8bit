<#
.SYNOPSIS
  Prepares a clean, self-contained RetroBox 8-Bit USB ROM library for Keenetic routers.

.DESCRIPTION
  Zero external dependencies (works on stock Windows 11 PowerShell 5.1 / 7+):
  1. Sorts chaotic ROMs into clean platform folders (nes, md, snes, gb, gbc, gba, sms).
  2. Downloads real high-resolution boxart PNGs directly into <platform>\images\
     from Libretro Thumbnails (jsDelivr + GitHub Raw mirrors).
  3. Fetches real game descriptions (Russian Wikipedia first, then English Wikipedia).
  4. Generates clean EmulationStation / RetroBox gamelist.xml files with local
     ./images/... paths (no dead /api/cache/thumb/... URLs!).
  5. Incremental and resumable: keeps already downloaded images & descriptions on re-run.

.EXAMPLE
  .\deploy\prepare-roms.ps1 -SourceDir "D:\MyRoms"
  .\deploy\prepare-roms.ps1 -SourceDir "\\192.168.1.1\USB\Games" -SkipSort
  .\deploy\prepare-roms.ps1 -SourceDir "D:\MessyRoms" -OutputDir "D:\CleanRoms"
#>

[CmdletBinding()]
param(
  [Parameter(Mandatory = $false)]
  [string]$SourceDir = '',
  [string]$OutputDir = '',
  [ValidateSet('auto', 'nes', 'md', 'snes', 'gb', 'gbc', 'gba', 'sms')]
  [string]$Platform = 'auto',
  [switch]$SkipSort,
  [switch]$SkipImages,
  [switch]$SkipWiki,
  [switch]$Force,
  [int]$MaxGames = 0
)

$ErrorActionPreference = 'Stop'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {}
try {
  [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {}
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$LibretroRepos = @{
  nes  = 'Nintendo_-_Nintendo_Entertainment_System'
  md   = 'Sega_-_Mega_Drive_-_Genesis'
  snes = 'Nintendo_-_Super_Nintendo_Entertainment_System'
  gb   = 'Nintendo_-_Game_Boy'
  gbc  = 'Nintendo_-_Game_Boy_Color'
  gba  = 'Nintendo_-_Game_Boy_Advance'
  sms  = 'Sega_-_Master_System_-_Mark_III'
}

$PlatformLabels = @{
  nes  = 'NES / Dendy'
  md   = 'Sega Mega Drive'
  snes = 'SNES'
  gb   = 'Game Boy'
  gbc  = 'Game Boy Color'
  gba  = 'Game Boy Advance'
  sms  = 'Sega Master System'
}

$RomExtensions = @(
  '.nes', '.unf', '.fds', '.fc',
  '.md', '.bin', '.gen', '.smd',
  '.sfc', '.smc', '.fig', '.swc',
  '.gb', '.gbc', '.gba',
  '.sms', '.gg',
  '.zip', '.7z'
)

function Detect-Platform([string]$FileName, [string]$FullPath) {
  if ($Platform -and $Platform -ne 'auto') { return $Platform }
  $ext = [System.IO.Path]::GetExtension($FileName).ToLowerInvariant()
  switch ($ext) {
    { $_ -in @('.nes', '.unf', '.fds', '.fc') } { return 'nes' }
    { $_ -in @('.md', '.gen', '.smd') } { return 'md' }
    { $_ -in @('.sfc', '.smc', '.fig', '.swc') } { return 'snes' }
    '.gba' { return 'gba' }
    '.gbc' { return 'gbc' }
    '.gb'  { return 'gb' }
    { $_ -in @('.sms', '.gg') } { return 'sms' }
    '.bin' { return 'md' }
  }
  $s = $FullPath.ToLowerInvariant()
  if ($s -match 'mega\s*drive|genesis|goodgen|genmerge|\\md\\|/md/|sega') { return 'md' }
  if ($s -match 'dendy|\u0434\u0435\u043D\u0434\u0438|\\nes\\|/nes/|famicom') { return 'nes' }
  if ($s -match 'snes|super\s*nintendo|super\s*famicom') { return 'snes' }
  if ($s -match 'game\s*boy\s*advance|\\gba\\|/gba/') { return 'gba' }
  if ($s -match 'game\s*boy\s*color|\\gbc\\|/gbc/') { return 'gbc' }
  if ($s -match 'game\s*boy|\\gb\\|/gb/') { return 'gb' }
  if ($s -match 'master\s*system|game\s*gear|\\sms\\|/sms/') { return 'sms' }
  return 'nes'
}

function Clean-Title([string]$Stem) {
  $t = $Stem -replace '\([^)]*\)', ' '
  $t = $t -replace '\[[^\]]*\]', ' '
  $t = $t -replace '_', ' '
  $t = $t -replace '\s+', ' '
  return $t.Trim()
}

function Get-LibretroCandidates([string]$RawStem) {
  $list = New-Object System.Collections.Generic.List[string]
  $seen = @{}
  $add = {
    param([string]$v)
    $clean = ($v -replace '[&*/:`<>?\\|"]', '_').Trim()
    if ($clean -and -not $seen.ContainsKey($clean.ToLowerInvariant())) {
      $seen[$clean.ToLowerInvariant()] = $true
      $list.Add($clean)
    }
  }

  & $add $RawStem
  $base = Clean-Title $RawStem
  & $add $base

  if ($base -match '^(.+),\s*(The|A|An)$') {
    & $add ("$($Matches[2]) $($Matches[1])")
  } elseif ($base -match '^(The|A|An)\s+(.+)$') {
    & $add ("$($Matches[2]), $($Matches[1])")
  }

  $variants = @($list.ToArray())
  $suffixes = @('(USA)', '(World)', '(Europe)', '(Japan)', '(USA, Europe)')
  foreach ($v in ($variants | Select-Object -First 3)) {
    if ($v -notmatch '\(') {
      foreach ($s in $suffixes) {
        & $add ("$v $s")
      }
    }
  }
  return $list.ToArray()
}

function Download-Boxart([string]$PlatformId, [string]$RawStem, [string]$DestPath) {
  $repo = $LibretroRepos[$PlatformId]
  if (-not $repo) { return $false }

  $candidates = @(Get-LibretroCandidates -RawStem $RawStem)
  $probes = New-Object System.Collections.Generic.List[string]
  foreach ($cand in ($candidates | Select-Object -First 4)) {
    $enc = [System.Uri]::EscapeDataString($cand)
    $probes.Add("https://cdn.jsdelivr.net/gh/libretro-thumbnails/$repo@master/Named_Boxarts/$enc.png")
  }
  foreach ($cand in ($candidates | Select-Object -First 2)) {
    $enc = [System.Uri]::EscapeDataString($cand)
    $probes.Add("https://cdn.jsdelivr.net/gh/libretro-thumbnails/$repo@master/Named_Snaps/$enc.png")
  }
  if ($candidates.Count -gt 0) {
    $enc0 = [System.Uri]::EscapeDataString($candidates[0])
    $probes.Add("https://raw.githubusercontent.com/libretro-thumbnails/$repo/master/Named_Boxarts/$enc0.png")
  }

  foreach ($url in $probes) {
    try {
      $req = [System.Net.HttpWebRequest]::Create($url)
      $req.Method = 'GET'
      $req.Timeout = 2500
      $req.ReadWriteTimeout = 2500
      $req.UserAgent = 'RetroBox-PrepareRoms/1.0'
      $resp = $req.GetResponse()
      try {
        $stream = $resp.GetResponseStream()
        $fs = [System.IO.File]::Create($DestPath)
        try {
          $stream.CopyTo($fs)
        } finally {
          $fs.Dispose()
        }
      } finally {
        $resp.Close()
      }
      if ((Get-Item -LiteralPath $DestPath).Length -gt 800) {
        return $true
      }
      Remove-Item -LiteralPath $DestPath -Force -ErrorAction SilentlyContinue
    } catch {
      if (Test-Path -LiteralPath $DestPath) {
        Remove-Item -LiteralPath $DestPath -Force -ErrorAction SilentlyContinue
      }
    }
  }
  return $false
}

function Fetch-WikiDescription([string]$Title, [string]$Platform) {
  $clean = Clean-Title $Title
  if ($clean.Length -lt 2) { return $null }

  $langs = @('ru', 'en')
  foreach ($lang in $langs) {
    try {
      $ruWord = [System.Text.RegularExpressions.Regex]::Unescape('\u0438\u0433\u0440\u0430')
      $q = if ($lang -eq 'ru') { "$clean $ruWord" } else { "$clean video game" }
      $encQ = [System.Uri]::EscapeDataString($q)
      $apiUrl = "https://$lang.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=$encQ&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&exsentences=3&format=json"
      $resp = Invoke-RestMethod -Uri $apiUrl -TimeoutSec 4 -Headers @{ 'User-Agent' = 'RetroBox-PrepareRoms/1.0' }
      if (-not $resp -or -not $resp.query -or -not $resp.query.pages) { continue }
      foreach ($p in $resp.query.pages.PSObject.Properties) {
        $extract = [string]$p.Value.extract
        if (-not $extract -or $extract.Length -lt 45) { continue }
        $low = $extract.ToLowerInvariant()
        if ($low -match '\u0432\u0438\u0434\u0435\u043E\u0438\u0433\u0440|\u043A\u043E\u043C\u043F\u044C\u044E\u0442\u0435\u0440\u043D|\u0438\u0433\u0440\u0430 \u0434\u043B\u044F|\u0430\u0440\u043A\u0430\u0434\u043D|\u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0435\u0440|\u0448\u0443\u0442\u0435\u0440|video game|platformer|arcade game|nintendo|sega|famicom|genesis|dendy') {
          return ($extract -replace '\s+', ' ').Trim()
        }
      }
    } catch {
      # Try next language silently
    }
  }
  return $null
}

function Load-ExistingGamelist([string]$XmlPath) {
  $map = @{}
  if (-not (Test-Path -LiteralPath $XmlPath)) { return $map }
  try {
    [xml]$doc = Get-Content -LiteralPath $XmlPath -Raw -Encoding UTF8
    foreach ($g in $doc.gameList.game) {
      $p = [string]$g.path
      if (-not $p) { continue }
      $key = ($p -replace '^\./', '').Replace('\', '/').ToLowerInvariant()
      $desc = [string]$g.desc
      if ($desc -and $desc -match '\u041E\u0431\u0440\u0430\u0437 \u043A\u0430\u0440\u0442\u0440\u0438\u0434\u0436\u0430') { $desc = '' }
      $img = [string]$g.image
      if ($img -match '^/api/') { $img = '' }
      $map[$key] = @{
        name      = [string]$g.name
        desc      = $desc
        image     = $img
        developer = [string]$g.developer
        genre     = [string]$g.genre
        year      = [string]$g.releasedate
        players   = [string]$g.players
      }
    }
  } catch {
    # Ignore corrupt XML and rebuild cleanly
  }
  return $map
}

function Write-GamelistXml([string]$XmlPath, [array]$Entries) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine('<?xml version="1.0" encoding="utf-8"?>')
  [void]$sb.AppendLine('<gameList>')
  foreach ($e in $Entries) {
    $esc = { param([string]$s) [System.Security.SecurityElement]::Escape([string]$s) }
    [void]$sb.AppendLine('  <game>')
    [void]$sb.AppendLine("    <path>$(& $esc $e.path)</path>")
    [void]$sb.AppendLine("    <name>$(& $esc $e.name)</name>")
    if ($e.desc)      { [void]$sb.AppendLine("    <desc>$(& $esc $e.desc)</desc>") }
    if ($e.image)     { [void]$sb.AppendLine("    <image>$(& $esc $e.image)</image>") }
    if ($e.developer) { [void]$sb.AppendLine("    <developer>$(& $esc $e.developer)</developer>") }
    if ($e.genre)     { [void]$sb.AppendLine("    <genre>$(& $esc $e.genre)</genre>") }
    if ($e.year)      { [void]$sb.AppendLine("    <releasedate>$(& $esc $e.year)</releasedate>") }
    if ($e.players)   { [void]$sb.AppendLine("    <players>$(& $esc $e.players)</players>") }
    [void]$sb.AppendLine('  </game>')
  }
  [void]$sb.AppendLine('</gameList>')
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($XmlPath, $sb.ToString(), $utf8NoBom)
}

if (-not $SourceDir) {
  $SourceDir = Read-Host 'Path to ROM folder (example: D:\MyRoms or \\192.168.1.1\USB\Games)'
}
$SourceDir = $SourceDir.Trim('"').Trim()
if (-not (Test-Path -LiteralPath $SourceDir)) {
  throw "Folder not found: $SourceDir"
}

if (-not $OutputDir) {
  $OutputDir = $SourceDir
} else {
  $OutputDir = $OutputDir.Trim('"').Trim()
  New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  RetroBox 8-Bit: ROM Library Organizer & Media Scraper' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host "[INFO] Source: $SourceDir" -ForegroundColor Gray
Write-Host "[INFO] Target: $OutputDir" -ForegroundColor Gray

$allFiles = @(Get-ChildItem -LiteralPath $SourceDir -Recurse -File | Where-Object {
  $ext = $_.Extension.ToLowerInvariant()
  ($RomExtensions -contains $ext) -and
  ($_.Name -notmatch '^\._') -and
  ($_.FullName -notmatch '__MACOSX')
})

if ($MaxGames -gt 0 -and $allFiles.Count -gt $MaxGames) {
  $allFiles = @($allFiles | Select-Object -First $MaxGames)
}

Write-Host "[OK]   Found ROM files: $($allFiles.Count)" -ForegroundColor Green

$byPlatform = @{}
foreach ($f in $allFiles) {
  $plat = Detect-Platform -FileName $f.Name -FullPath $f.FullName
  if (-not $byPlatform.ContainsKey($plat)) {
    $byPlatform[$plat] = New-Object System.Collections.Generic.List[object]
  }
  $targetFile = $f.FullName
  if (-not $SkipSort) {
    $platDir = Join-Path $OutputDir $plat
    New-Item -ItemType Directory -Path $platDir -Force | Out-Null
    $dest = Join-Path $platDir $f.Name
    if ($f.FullName.ToLowerInvariant() -ne $dest.ToLowerInvariant()) {
      if ($OutputDir.ToLowerInvariant() -eq $SourceDir.ToLowerInvariant()) {
        if (-not (Test-Path -LiteralPath $dest)) {
          Move-Item -LiteralPath $f.FullName -Destination $dest
        }
      } else {
        if (-not (Test-Path -LiteralPath $dest)) {
          Copy-Item -LiteralPath $f.FullName -Destination $dest
        }
      }
      $targetFile = $dest
    }
  }
  $byPlatform[$plat].Add((Get-Item -LiteralPath $targetFile))
}

$totalDownloaded = 0
$totalDescribed = 0

foreach ($plat in $byPlatform.Keys | Sort-Object) {
  $games = $byPlatform[$plat]
  $platDir = if (-not $SkipSort) { Join-Path $OutputDir $plat } else { $OutputDir }
  $imgDir = Join-Path $platDir 'images'
  New-Item -ItemType Directory -Path $imgDir -Force | Out-Null

  $xmlPath = Join-Path $platDir 'gamelist.xml'
  $existing = Load-ExistingGamelist -XmlPath $xmlPath
  $outEntries = New-Object System.Collections.Generic.List[object]

  Write-Host ''
  Write-Host "[INFO] Processing $($PlatformLabels[$plat]) ($($games.Count) games)..." -ForegroundColor Cyan

  $idx = 0
  foreach ($gf in $games) {
    $idx++
    $relPath = './' + $gf.Name
    if ($SkipSort -and $gf.FullName.StartsWith($OutputDir, [System.StringComparison]::OrdinalIgnoreCase)) {
      $relPath = './' + $gf.FullName.Substring($OutputDir.Length).TrimStart('\', '/').Replace('\', '/')
    }
    $xmlKey = ($relPath -replace '^\./', '').Replace('\', '/').ToLowerInvariant()
    $prev = $existing[$xmlKey]

    $stem = [System.IO.Path]::GetFileNameWithoutExtension($gf.Name)
    $displayTitle = if ($prev -and $prev.name) { $prev.name } else { Clean-Title $stem }
    $imgFileName = "$stem.png"
    $imgFullPath = Join-Path $imgDir $imgFileName
    $imgRel = ''

    if (Test-Path -LiteralPath $imgFullPath) {
      $imgRel = "./images/$imgFileName"
    } elseif (-not $SkipImages) {
      $ok = Download-Boxart -PlatformId $plat -RawStem $stem -DestPath $imgFullPath
      if ($ok) {
        $imgRel = "./images/$imgFileName"
        $totalDownloaded++
        Write-Host "  [$idx/$($games.Count)] +art $displayTitle" -ForegroundColor Green
      }
    }

    $desc = if ($prev -and $prev.desc -and -not $Force) { $prev.desc } else { '' }
    if (-not $desc -and -not $SkipWiki) {
      $fetched = Fetch-WikiDescription -Title $displayTitle -Platform $plat
      if ($fetched) {
        $desc = $fetched
        $totalDescribed++
      }
    }

    $outEntries.Add(@{
      path      = $relPath
      name      = $displayTitle
      desc      = $desc
      image     = $imgRel
      developer = if ($prev) { $prev.developer } else { '' }
      genre     = if ($prev) { $prev.genre } else { '' }
      year      = if ($prev) { $prev.year } else { '' }
      players   = if ($prev) { $prev.players } else { '' }
    })

    if (($idx % 25) -eq 0) {
      Write-GamelistXml -XmlPath $xmlPath -Entries $outEntries.ToArray()
      Write-Host "  [$idx/$($games.Count)] checkpoint saved -> gamelist.xml" -ForegroundColor Gray
    }
  }

  Write-GamelistXml -XmlPath $xmlPath -Entries $outEntries.ToArray()
  Write-Host "[OK]   Saved $xmlPath ($($outEntries.Count) entries)" -ForegroundColor Green
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host "  Done! Covers downloaded: $totalDownloaded | Descriptions: $totalDescribed" -ForegroundColor Green
Write-Host '  Copy/keep this folder on the router USB disk, then click' -ForegroundColor Gray
Write-Host '  "Scan /roms/" in RetroBox Catalog.' -ForegroundColor Gray
Write-Host '============================================================' -ForegroundColor DarkCyan
