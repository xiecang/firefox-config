<#
.SYNOPSIS
  Firefox-Config One-Click Installer for Windows (PowerShell 5.1+ / 7+).

.DESCRIPTION
  Supports both local checkout (`.\install.ps1`) and remote one-liner execution:
    irm https://raw.githubusercontent.com/xiecang/firefox-config/master/install.ps1 | iex

.EXAMPLE
  .\install.ps1 -DryRun
  .\install.ps1
  .\install.ps1 -WithAddons
  .\install.ps1 -Profile "C:\Users\Me\AppData\Roaming\Mozilla\Firefox\Profiles\xxxx.default-release" -SkipProgram
#>
[CmdletBinding()]
param(
  [string]$Profile = "",
  [string]$ProfileName = "default-release",
  [string]$ProgramDir = "",
  [switch]$SkipProgram,
  [switch]$WithAddons,
  [switch]$NoRestart,
  [string]$Branch = "master",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$RepoOwner = "xiecang"
$RepoName  = "firefox-config"

function Write-Log([string]$Message)  { Write-Host "[firefox-config] $Message" }
function Write-Warn([string]$Message) { Write-Warning "[firefox-config] $Message" }

function Resolve-FirefoxProfile {
  param([string]$ExplicitProfile, [string]$WantedName)

  if ($ExplicitProfile) {
    return (Resolve-Path -LiteralPath $ExplicitProfile).Path
  }

  $baseDir = Join-Path $env:APPDATA "Mozilla\Firefox"
  $iniPath = Join-Path $baseDir "profiles.ini"

  if (Test-Path -LiteralPath $iniPath) {
    $sections = @()
    $current = $null
    foreach ($rawLine in Get-Content -LiteralPath $iniPath -Encoding UTF8) {
      $line = $rawLine.Trim()
      if (-not $line -or $line.StartsWith("#") -or $line.StartsWith(";")) { continue }
      if ($line -match '^\[([^\]]+)\]$') {
        $current = @{ Section = $Matches[1]; Values = @{} }
        $sections += $current
      } elseif ($current -and $line.Contains("=")) {
        $idx = $line.IndexOf("=")
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim()
        $current.Values[$k] = $v
      }
    }

    $installDefaults = @{}
    foreach ($s in $sections) {
      if ($s.Section.StartsWith("Install") -and $s.Values["Default"]) {
        $installDefaults[$s.Values["Default"]] = $true
      }
    }

    $profiles = @()
    foreach ($s in $sections) {
      if (-not $s.Section.StartsWith("Profile") -or -not $s.Values["Path"]) { continue }
      $rawPath = $s.Values["Path"] -replace '/', '\'
      $isRelative = $s.Values["IsRelative"] -ne "0"
      $fullPath = if ($isRelative) { Join-Path $baseDir $rawPath } else { $rawPath }
      $profiles += @{
        Name      = $s.Values["Name"]
        RawPath   = $s.Values["Path"]
        FullPath  = $fullPath
        IsDefault = ($s.Values["Default"] -eq "1") -or $installDefaults.ContainsKey($s.Values["Path"])
      }
    }

    $exact = $profiles | Where-Object {
      ($_.Name -eq $WantedName -or (Split-Path -Leaf $_.FullPath).EndsWith(".$WantedName")) -and (Test-Path -LiteralPath $_.FullPath)
    } | Select-Object -First 1
    if ($exact) { return $exact.FullPath }

    $def = $profiles | Where-Object { $_.IsDefault -and (Test-Path -LiteralPath $_.FullPath) } | Select-Object -First 1
    if ($def) { return $def.FullPath }
  }

  $profilesDir = Join-Path $baseDir "Profiles"
  if (Test-Path -LiteralPath $profilesDir) {
    $matched = Get-ChildItem -LiteralPath $profilesDir -Directory | Where-Object {
      $_.Name -eq $WantedName -or $_.Name.EndsWith(".$WantedName")
    } | Select-Object -First 1
    if ($matched) { return $matched.FullName }
  }

  throw "Could not auto-discover Firefox profile '$WantedName' under $baseDir. Pass -Profile '<path>' explicitly (check about:profiles)."
}

function Resolve-FirefoxProgramDir {
  param([string]$ExplicitDir)
  if ($ExplicitDir) {
    return $ExplicitDir
  }
  $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ }
  $candidates = $roots | ForEach-Object { Join-Path $_ "Mozilla Firefox" } | Where-Object { Test-Path -LiteralPath $_ }
  return ($candidates | Select-Object -First 1)
}

function Resolve-StartupCacheDir {
  param([string]$ProfileDir)
  $folder = Split-Path -Leaf $ProfileDir
  $localParent = Join-Path $env:LOCALAPPDATA "Mozilla\Firefox\Profiles\$folder"
  if (Test-Path -LiteralPath $localParent) {
    return (Join-Path $localParent "startupCache")
  }
  return (Join-Path $ProfileDir "startupCache")
}

function Backup-IfExists {
  param([string]$Target, [string]$Stamp, [bool]$IsDryRun)
  if (-not (Test-Path -LiteralPath $Target)) { return }
  $backupPath = "$Target.backup-$Stamp"
  if ($IsDryRun) {
    Write-Log "[dry-run] backup $Target -> $backupPath"
  } else {
    Move-Item -LiteralPath $Target -Destination $backupPath
    Write-Log "Backed up $Target -> $backupPath"
  }
}

function Stop-FirefoxGracefully {
  param([bool]$IsDryRun)
  $procs = @(Get-Process -Name "firefox" -ErrorAction SilentlyContinue)
  if ($procs.Count -eq 0) {
    Write-Log "Firefox is not currently running."
    return $false
  }
  if ($IsDryRun) {
    Write-Log "[dry-run] gracefully quit running Firefox"
    return $true
  }
  Write-Log "Requesting Firefox to quit gracefully..."
  foreach ($p in $procs) {
    try { [void]$p.CloseMainWindow() } catch {}
  }
  for ($i = 0; $i -lt 30; $i++) {
    if (@(Get-Process -Name "firefox" -ErrorAction SilentlyContinue).Count -eq 0) {
      Write-Log "Firefox exited cleanly."
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  throw "Firefox did not exit within 15 seconds. Please close Firefox manually and re-run."
}

$tmpRoot = $null
try {
  # 1. Resolve local checkout vs remote archive
  $sourceDir = $null
  if ($PSScriptRoot -and
      (Test-Path -LiteralPath (Join-Path $PSScriptRoot "user.js")) -and
      (Test-Path -LiteralPath (Join-Path $PSScriptRoot "chrome\userChrome.css")) -and
      (Test-Path -LiteralPath (Join-Path $PSScriptRoot "program\config.js"))) {
    $sourceDir = $PSScriptRoot
  } else {
    $zipUrl = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$Branch.zip"
    if ($DryRun) {
      Write-Log "[dry-run] download $zipUrl"
      $sourceDir = "__REMOTE_SOURCE__"
    } else {
      $tmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("firefox-config-install-" + [Guid]::NewGuid().ToString("N"))
      New-Item -ItemType Directory -Path $tmpRoot -Force | Out-Null
      $zipFile = Join-Path $tmpRoot "repo.zip"
      Write-Log "Downloading $RepoOwner/$RepoName ($Branch)..."
      Invoke-WebRequest -Uri $zipUrl -OutFile $zipFile -UseBasicParsing
      Expand-Archive -Path $zipFile -DestinationPath $tmpRoot -Force
      $extracted = Get-ChildItem -LiteralPath $tmpRoot -Directory | Select-Object -First 1
      if (-not $extracted -or -not (Test-Path -LiteralPath (Join-Path $extracted.FullName "user.js"))) {
        throw "Downloaded archive is missing expected repository files."
      }
      $sourceDir = $extracted.FullName
    }
  }

  # 2. Discover profile
  $profileDir = Resolve-FirefoxProfile -ExplicitProfile $Profile -WantedName $ProfileName
  if (-not (Test-Path -LiteralPath $profileDir -PathType Container)) {
    throw "Profile directory does not exist: $profileDir"
  }
  if ($sourceDir -ne "__REMOTE_SOURCE__" -and ($profileDir.TrimEnd('\') -ieq $sourceDir.TrimEnd('\'))) {
    throw "Refusing to deploy into the repository root itself."
  }
  Write-Log "Target profile: $profileDir"

  # 3. Stop running Firefox if restarting
  $wasRunning = $false
  if (-not $NoRestart) {
    $wasRunning = Stop-FirefoxGracefully -IsDryRun ([bool]$DryRun)
  }

  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"

  # 4. Deploy chrome/ and user.js
  $dstChrome = Join-Path $profileDir "chrome"
  $dstUserJs = Join-Path $profileDir "user.js"

  Backup-IfExists -Target $dstChrome -Stamp $stamp -IsDryRun ([bool]$DryRun)
  if ($DryRun) {
    Write-Log "[dry-run] copy chrome\ -> $dstChrome"
  } else {
    Copy-Item -LiteralPath (Join-Path $sourceDir "chrome") -Destination $dstChrome -Recurse -Force
    Write-Log "Copied chrome\ -> $dstChrome"
  }

  Backup-IfExists -Target $dstUserJs -Stamp $stamp -IsDryRun ([bool]$DryRun)
  if ($DryRun) {
    Write-Log "[dry-run] copy user.js -> $dstUserJs"
  } else {
    Copy-Item -LiteralPath (Join-Path $sourceDir "user.js") -Destination $dstUserJs -Force
    Write-Log "Copied user.js -> $dstUserJs"
  }

  # 5. Deploy program/ (fx-autoconfig loader)
  $resolvedProgramDir = Resolve-FirefoxProgramDir -ExplicitDir $ProgramDir
  if (-not $SkipProgram) {
    if (-not $resolvedProgramDir -or -not (Test-Path -LiteralPath $resolvedProgramDir -PathType Container)) {
      Write-Warn "Could not auto-detect Mozilla Firefox install directory. Pass -ProgramDir '<path>' to install fx-autoconfig."
    } else {
      $cfgDst  = Join-Path $resolvedProgramDir "config.js"
      $prefDir = Join-Path $resolvedProgramDir "defaults\pref"
      $prefDst = Join-Path $prefDir "config-prefs.js"
      if ($DryRun) {
        Write-Log "[dry-run] copy program\config.js -> $cfgDst"
        Write-Log "[dry-run] copy program\defaults\pref\config-prefs.js -> $prefDst"
      } else {
        try {
          New-Item -ItemType Directory -Path $prefDir -Force | Out-Null
          Copy-Item -LiteralPath (Join-Path $sourceDir "program\config.js") -Destination $cfgDst -Force
          Copy-Item -LiteralPath (Join-Path $sourceDir "program\defaults\pref\config-prefs.js") -Destination $prefDst -Force
          Write-Log "Installed fx-autoconfig loader -> $resolvedProgramDir"
        } catch [System.UnauthorizedAccessException] {
          Write-Warn "Administrator privileges are required to write into $resolvedProgramDir."
          Write-Warn "Re-run this script in an elevated PowerShell window to complete fx-autoconfig installation."
        }
      }
    }
  } else {
    Write-Log "Skipping program\ deployment (-SkipProgram)."
  }

  # 6. Optional companion add-ons
  if ($WithAddons) {
    $extDir = Join-Path $profileDir "extensions"
    $addons = @(
      @{ Name = "Sidebery"; Slug = "sidebery"; Xpi = "{3c078156-979c-498b-8990-85f7987dd929}.xpi" },
      @{ Name = "Adaptive Tab Bar Colour"; Slug = "adaptive-tab-bar-colour"; Xpi = "ATBC@EasonWong.xpi" },
      @{ Name = "Firefox Multi-Account Containers"; Slug = "multi-account-containers"; Xpi = "@testpilot-containers.xpi" }
    )
    if ($DryRun) {
      foreach ($a in $addons) {
        Write-Log "[dry-run] download $($a.Name) -> $(Join-Path $extDir $a.Xpi)"
      }
    } else {
      New-Item -ItemType Directory -Path $extDir -Force | Out-Null
      foreach ($a in $addons) {
        $dst = Join-Path $extDir $a.Xpi
        if (Test-Path -LiteralPath $dst) {
          Write-Log "Add-on already present, skipping: $($a.Name) ($($a.Xpi))"
          continue
        }
        $url = "https://addons.mozilla.org/firefox/downloads/latest/$($a.Slug)/latest.xpi"
        Write-Log "Downloading $($a.Name) from Mozilla Add-ons..."
        Invoke-WebRequest -Uri $url -OutFile $dst -UseBasicParsing
      }
    }
  }

  # 7. Clear startupCache
  $cacheDir = Resolve-StartupCacheDir -ProfileDir $profileDir
  if ($DryRun) {
    Write-Log "[dry-run] clear startupCache $cacheDir"
  } elseif (Test-Path -LiteralPath $cacheDir) {
    Remove-Item -LiteralPath $cacheDir -Recurse -Force
    Write-Log "Cleared startupCache: $cacheDir"
  } else {
    Write-Log "No startupCache found at $cacheDir (skipped)."
  }

  # 8. Relaunch Firefox
  if (-not $NoRestart -and $wasRunning) {
    if ($DryRun) {
      Write-Log "[dry-run] launch Firefox"
    } elseif ($resolvedProgramDir -and (Test-Path -LiteralPath (Join-Path $resolvedProgramDir "firefox.exe"))) {
      Write-Log "Launching Firefox..."
      Start-Process -FilePath (Join-Path $resolvedProgramDir "firefox.exe")
    } else {
      Write-Warn "Could not locate firefox.exe to relaunch; please start Firefox manually."
    }
  }

  Write-Host @"

[firefox-config] Installation complete!
Next steps:
  1. Open Firefox (if not auto-restarted).
  2. Install/enable Sidebery (recommended) and optionally ATBC:
     - Sidebery: https://addons.mozilla.org/firefox/addon/sidebery/
     - ATBC (optional): https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/
  3. Import presets from extensions\ (see extensions\README.md):
     - Sidebery Settings -> Help -> Import data -> extensions\sidebery\sidebery-config.json
     - ATBC Settings (optional) -> Import settings -> extensions\atbc\atbc_pref.json
  4. Press Alt+S (or click the pin icon in the sidebar header) anytime to toggle Sidebery auto-hide.
"@
} finally {
  if ($tmpRoot -and (Test-Path -LiteralPath $tmpRoot)) {
    Remove-Item -LiteralPath $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
