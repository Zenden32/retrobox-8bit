$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

try {
    $Host.UI.RawUI.WindowTitle = 'RetroBox Win11 Launcher'
} catch {}

function Refresh-SessionPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = @($machine, $user, $env:Path) -join ';'
}

function Open-EmulatorWindow([string]$Url) {
    $pf = [Environment]::GetFolderPath('ProgramFiles')
    $pf86 = [Environment]::GetFolderPath('ProgramFilesX86')
    $la = [Environment]::GetFolderPath('LocalApplicationData')

    $edge = @(
        (Join-Path $pf86 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $pf 'Microsoft\Edge\Application\msedge.exe')
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

    $chrome = @(
        (Join-Path $pf 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $pf86 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $la 'Google\Chrome\Application\chrome.exe')
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

    if ($edge) {
        Start-Process -FilePath $edge -ArgumentList "--app=$Url"
    } elseif ($chrome) {
        Start-Process -FilePath $chrome -ArgumentList "--app=$Url"
    } else {
        Start-Process -FilePath $Url
    }
}

try {
    $root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
    Set-Location -LiteralPath $root

    Write-Host '==================================================' -ForegroundColor Cyan
    Write-Host '  RetroBox 8-Bit: Windows 11 Auto-Launcher' -ForegroundColor Cyan
    Write-Host '==================================================' -ForegroundColor Cyan
    Write-Host ''

    Refresh-SessionPath

    $nodeCmd = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        $nodeCmd = Get-Command 'node' -ErrorAction SilentlyContinue
    }

    if (-not $nodeCmd) {
        Write-Host '[1/4] Installing Node.js LTS via winget...' -ForegroundColor Yellow
        $wingetCmd = Get-Command 'winget.exe' -ErrorAction SilentlyContinue
        if (-not $wingetCmd) {
            Write-Host 'winget not found. Opening https://nodejs.org/ - install Node.js LTS and run this script again.' -ForegroundColor Red
            Start-Process 'https://nodejs.org/'
            Read-Host 'Press Enter to exit'
            exit 1
        }
        & $wingetCmd.Source install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        Refresh-SessionPath
        $nodeCmd = Get-Command 'node.exe' -ErrorAction SilentlyContinue
        if (-not $nodeCmd) {
            Write-Host 'Node.js installed, please restart Windows or close and reopen this launcher.' -ForegroundColor Yellow
            Read-Host 'Press Enter to exit'
            exit 1
        }
    }

    $npmCmd = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
    if (-not $npmCmd) {
        $npmCmd = Get-Command 'npm' -ErrorAction SilentlyContinue
    }
    if (-not $npmCmd) {
        throw 'npm not found next to Node.js. Please reinstall Node.js LTS from nodejs.org.'
    }

    Write-Host "[1/4] Node.js OK: $(& $nodeCmd.Source -v)" -ForegroundColor Green

    if ((Test-Path '.env.example') -and -not (Test-Path '.env')) {
        Copy-Item '.env.example' '.env' -Force
    }

    $tsxBin = Join-Path $root 'node_modules\.bin\tsx.cmd'
    $sevenZipPkg = Join-Path $root 'node_modules\7z-wasm\package.json'
    $depsStamp = Join-Path $root 'node_modules\.retrobox-deps-stamp'
    $needsInstall = (
        (-not (Test-Path 'node_modules')) -or
        (-not (Test-Path $tsxBin)) -or
        (-not (Test-Path $sevenZipPkg))
    )
    if (-not $needsInstall -and (Test-Path 'package.json')) {
        try {
            if (-not (Test-Path $depsStamp)) {
                $needsInstall = $true
            } elseif ((Get-Item 'package.json').LastWriteTimeUtc -gt (Get-Item $depsStamp).LastWriteTimeUtc) {
                $needsInstall = $true
            }
        } catch {
            $needsInstall = $true
        }
    }

    if ($needsInstall) {
        Write-Host '[2/4] Installing/updating packages (npm install)...' -ForegroundColor Yellow
        & $npmCmd.Source install --legacy-peer-deps --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) {
            throw "npm install failed with code $LASTEXITCODE. Check internet connection."
        }
        try {
            New-Item -ItemType File -Path $depsStamp -Force | Out-Null
        } catch {}
    } else {
        Write-Host '[2/4] Dependencies OK.' -ForegroundColor Green
    }

    $needsBuild = -not (Test-Path 'dist\index.html')
    if (-not $needsBuild) {
        try {
            $distTime = (Get-Item 'dist\index.html').LastWriteTimeUtc
            $watchItems = @()
            foreach ($p in @('index.html', 'package.json', 'server.ts', 'vite.config.ts')) {
                if (Test-Path $p) { $watchItems += Get-Item $p }
            }
            foreach ($d in @('src', 'server')) {
                if (Test-Path $d) { $watchItems += Get-ChildItem -Path $d -Recurse -File }
            }
            $newest = $watchItems | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
            if ($newest -and $newest.LastWriteTimeUtc -gt $distTime) {
                $needsBuild = $true
            }
        } catch {
            $needsBuild = $true
        }
    }

    if ($needsBuild) {
        Write-Host '[3/4] Building production app (npm run build)...' -ForegroundColor Yellow
        & $npmCmd.Source run build
        if ($LASTEXITCODE -ne 0) {
            Write-Host 'Production build skipped, falling back to dev server.' -ForegroundColor Yellow
        }
    } else {
        Write-Host '[3/4] Build ready (up to date).' -ForegroundColor Green
    }

    try {
        $desktop = [Environment]::GetFolderPath('Desktop')
        $batPath = Join-Path $root 'RetroBox-Win11.bat'
        if ($desktop -and (Test-Path $desktop) -and (Test-Path $batPath)) {
            $lnk = Join-Path $desktop 'RetroBox 8-Bit.lnk'
            if (-not (Test-Path $lnk)) {
                $ws = New-Object -ComObject WScript.Shell
                $sc = $ws.CreateShortcut($lnk)
                $sc.TargetPath = $batPath
                $sc.WorkingDirectory = $root
                $sc.Description = 'RetroBox 8-Bit Emulator'
                $sc.Save()
            }
        }
    } catch {}

    $port = if ($env:PORT) { $env:PORT } else { '3000' }
    $url = "http://localhost:$port"
    $alreadyUp = $false
    try {
        $null = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1
        $alreadyUp = $true
    } catch {}

    if ($alreadyUp) {
        Write-Host '[4/4] Server already running - opening RetroBox window...' -ForegroundColor Green
        Open-EmulatorWindow $url
        Start-Sleep -Seconds 2
        exit 0
    }

    $waiterScript = @"
`$u = '$url'
for (`$i = 0; `$i -lt 120; `$i++) {
  try {
    `$null = Invoke-WebRequest -UseBasicParsing -Uri `$u -TimeoutSec 1
    break
  } catch {
    Start-Sleep -Milliseconds 400
  }
}
`$pf = [Environment]::GetFolderPath('ProgramFiles')
`$pf86 = [Environment]::GetFolderPath('ProgramFilesX86')
`$la = [Environment]::GetFolderPath('LocalApplicationData')
`$e = @((Join-Path `$pf86 'Microsoft\Edge\Application\msedge.exe'), (Join-Path `$pf 'Microsoft\Edge\Application\msedge.exe')) | Where-Object { `$_ -and (Test-Path `$_) } | Select-Object -First 1
`$c = @((Join-Path `$pf 'Google\Chrome\Application\chrome.exe'), (Join-Path `$pf86 'Google\Chrome\Application\chrome.exe'), (Join-Path `$la 'Google\Chrome\Application\chrome.exe')) | Where-Object { `$_ -and (Test-Path `$_) } | Select-Object -First 1
if (`$e) { Start-Process -FilePath `$e -ArgumentList "--app=`$u" }
elseif (`$c) { Start-Process -FilePath `$c -ArgumentList "--app=`$u" }
else { Start-Process -FilePath `$u }
"@
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($waiterScript))
    Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -WindowStyle Hidden -EncodedCommand $encoded"

    Write-Host "[4/4] Starting RetroBox server at $url ..." -ForegroundColor Green
    if ($env:HOST -eq '0.0.0.0') {
        try {
            $lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
                Select-Object -ExpandProperty IPAddress -Unique
            foreach ($ip in $lanIps) {
                Write-Host "LAN access: http://${ip}:$port/ (phone/TV on the same Wi-Fi)" -ForegroundColor Cyan
            }
        } catch {}
    }
    Write-Host 'Keep this window open while playing (closing it stops the emulator server).' -ForegroundColor Gray
    Write-Host ''

    if ((Test-Path 'dist\index.html') -and (Test-Path $tsxBin)) {
        $env:NODE_ENV = 'production'
        & $tsxBin server.ts
    } else {
        & $npmCmd.Source run dev
    }

    if ($LASTEXITCODE -ne 0) {
        throw "Server exited with error code $LASTEXITCODE."
    }
} catch {
    Write-Host ''
    Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host ''
    Read-Host 'Press Enter to close this window'
    exit 1
}
