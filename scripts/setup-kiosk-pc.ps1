<#
.SYNOPSIS
  Automates Windows 10/11 Full-Shell-Replacement setup for the EWC Boardroom Kiosk.

.DESCRIPTION
  - Installs EWC Boardroom if not already installed (looks for "EWC Boardroom Setup *.exe").
  - Creates a dedicated Standard (non-admin) local user account ("BoardroomKiosk").
  - Configures per-user Shell Replacement so BoardroomKiosk launches ONLY EWC Boardroom,
    while Admin and other user accounts continue to load the normal Windows desktop (explorer.exe).
  - Enables Auto-Sign-In for BoardroomKiosk (uses Autologon64.exe if present, else Winlogon).
  - Disables sleep, screen blanking, lock-on-wake, lock screen, and touchscreen edge swipes.
  - Pre-seeds kiosk-config.json with the production Toolbox API URL and custom Admin PIN.

.NOTES
  Run as Administrator from your Admin account (or double-click Run-Kiosk-Setup.bat).
#>

[CmdletBinding()]
param(
  [string]$KioskUser = 'BoardroomKiosk',
  [string]$AppExePath = 'C:\Program Files\EWC Boardroom\EWC Boardroom.exe'
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Ensure-RegistryPath {
  param([Parameter(Mandatory)][string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) {
    New-Item -Path $Path -Force | Out-Null
  }
}

function Invoke-WithUserHive {
  param(
    [Parameter(Mandatory)][string]$HiveDatPath,
    [Parameter(Mandatory)][string]$MountName,
    [Parameter(Mandatory)][scriptblock]$Action
  )

  if (-not (Test-Path -LiteralPath $HiveDatPath)) {
    throw "Profile hive not found: $HiveDatPath"
  }

  $regMount = "HKU\$MountName"
  $psMount = "Registry::HKEY_USERS\$MountName"
  $loaded = $false

  try {
    $null = & reg.exe load $regMount $HiveDatPath 2>&1
    if ($LASTEXITCODE -ne 0) {
      throw "reg.exe load failed for $HiveDatPath (exit code $LASTEXITCODE)"
    }
    $loaded = $true
    & $Action $psMount
  }
  finally {
    if ($loaded) {
      [GC]::Collect()
      [GC]::WaitForPendingFinalizers()
      Start-Sleep -Milliseconds 250
      $null = & reg.exe unload $regMount 2>&1
      if ($LASTEXITCODE -ne 0) {
        Start-Sleep -Milliseconds 750
        [GC]::Collect()
        [GC]::WaitForPendingFinalizers()
        $null = & reg.exe unload $regMount 2>&1
      }
    }
  }
}

function Ensure-ProfileInitialized {
  param(
    [Parameter(Mandatory)][string]$SidString,
    [Parameter(Mandatory)][string]$Username
  )

  $profileKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$SidString"
  if (Test-Path -LiteralPath $profileKey) {
    $existingPath = (Get-ItemProperty -LiteralPath $profileKey -Name 'ProfileImagePath' -ErrorAction SilentlyContinue).ProfileImagePath
    if ($existingPath -and (Test-Path -LiteralPath (Join-Path $existingPath 'NTUSER.DAT'))) {
      return $existingPath
    }
  }

  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class EwcUserEnv {
  [DllImport("userenv.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern int CreateProfile(
    [MarshalAs(UnmanagedType.LPWStr)] string pszUserSid,
    [MarshalAs(UnmanagedType.LPWStr)] string pszUserName,
    [Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszProfilePath,
    uint cchProfilePath
  );
}
"@ -ErrorAction Stop

  $sb = New-Object System.Text.StringBuilder 260
  $hr = [EwcUserEnv]::CreateProfile($SidString, $Username, $sb, [uint32]$sb.Capacity)
  # 0 = S_OK, -2147024713 (0x800700B7) = ERROR_ALREADY_EXISTS
  if ($hr -ne 0 -and $hr -ne -2147024713) {
    throw ("CreateProfile failed with HRESULT 0x{0:X8}" -f $hr)
  }

  Start-Sleep -Milliseconds 300
  $profilePath = (Get-ItemProperty -LiteralPath $profileKey -Name 'ProfileImagePath' -ErrorAction SilentlyContinue).ProfileImagePath
  if (-not $profilePath) {
    $profilePath = $sb.ToString()
  }
  if (-not $profilePath -or -not (Test-Path -LiteralPath (Join-Path $profilePath 'NTUSER.DAT'))) {
    throw "Could not locate initialized NTUSER.DAT for $Username ($SidString)."
  }
  return $profilePath
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  EWC Boardroom Kiosk - Full Shell Replacement Setup' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

if (-not (Test-IsAdmin)) {
  Write-Host 'ERROR: Please run this script as Administrator (or use Run-Kiosk-Setup.bat).' -ForegroundColor Red
  exit 1
}

if ($env:USERNAME -ieq $KioskUser) {
  Write-Host "ERROR: You are currently signed in as '$KioskUser'. Sign in as an Administrator account and re-run this script." -ForegroundColor Red
  exit 1
}

# 1. Verify or install EWC Boardroom
if (-not (Test-Path -LiteralPath $AppExePath)) {
  Write-Host "EWC Boardroom executable not found at: $AppExePath" -ForegroundColor Yellow
  $searchDirs = @(
    $PSScriptRoot,
    (Split-Path -Parent $PSScriptRoot),
    (Join-Path (Split-Path -Parent $PSScriptRoot) 'release')
  ) | Select-Object -Unique

  $installer = $null
  foreach ($dir in $searchDirs) {
    if (Test-Path -LiteralPath $dir) {
      $found = Get-ChildItem -Path $dir -Filter 'EWC Boardroom Setup *.exe' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
      if ($found) {
        $installer = $found.FullName
        break
      }
    }
  }

  if (-not $installer) {
    Write-Host 'ERROR: Could not find "EWC Boardroom Setup *.exe". Install EWC Boardroom first or place the installer next to this script.' -ForegroundColor Red
    exit 1
  }

  Write-Host "Found installer: $installer" -ForegroundColor Green
  $installChoice = Read-Host 'Install EWC Boardroom silently now? (Y/N) [Y]'
  if ([string]::IsNullOrWhiteSpace($installChoice) -or $installChoice -match '^(y|yes)$') {
    Write-Host 'Running silent installer (/S)...' -ForegroundColor Cyan
    $proc = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
    if ($proc.ExitCode -ne 0) {
      Write-Host "ERROR: Installer exited with code $($proc.ExitCode)." -ForegroundColor Red
      exit 1
    }
  } else {
    Write-Host 'Setup cancelled. Install EWC Boardroom and re-run this script.' -ForegroundColor Yellow
    exit 1
  }

  if (-not (Test-Path -LiteralPath $AppExePath)) {
    Write-Host "ERROR: Expected executable still not found at $AppExePath after installation." -ForegroundColor Red
    exit 1
  }
}
Write-Host "[OK] Found EWC Boardroom at: $AppExePath" -ForegroundColor Green

# 2. Prompt for BoardroomKiosk password & custom 4-digit Admin PIN
Write-Host ''
while ($true) {
  $secPwd1 = Read-Host "Enter a password for local kiosk user '$KioskUser' (min 4 chars)" -AsSecureString
  $bstr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPwd1)
  $plainPwd1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr1)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr1)

  if ([string]::IsNullOrEmpty($plainPwd1) -or $plainPwd1.Length -lt 4) {
    Write-Host 'Password must be at least 4 characters.' -ForegroundColor Yellow
    continue
  }

  $secPwd2 = Read-Host "Confirm password for '$KioskUser'" -AsSecureString
  $bstr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPwd2)
  $plainPwd2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr2)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr2)

  if ($plainPwd1 -cne $plainPwd2) {
    Write-Host 'Passwords did not match. Please try again.' -ForegroundColor Yellow
    continue
  }
  break
}

$adminPin = '9999'
while ($true) {
  $pinInput = Read-Host 'Enter 4-digit Admin PIN for EWC Boardroom System Center [9999]'
  if ([string]::IsNullOrWhiteSpace($pinInput)) {
    $adminPin = '9999'
    break
  }
  if ($pinInput.Trim() -match '^\d{4}$') {
    $adminPin = $pinInput.Trim()
    break
  }
  Write-Host 'Admin PIN must be exactly 4 digits (0-9).' -ForegroundColor Yellow
}

# 3. Create or update local Standard account "BoardroomKiosk"
Write-Host ''
Write-Host "Configuring local Standard account '$KioskUser'..." -ForegroundColor Cyan
$existingUser = Get-LocalUser -Name $KioskUser -ErrorAction SilentlyContinue
if (-not $existingUser) {
  $null = New-LocalUser -Name $KioskUser `
    -Password $secPwd1 `
    -FullName 'EWC Boardroom Kiosk' `
    -Description 'EWC Boardroom Kiosk account' `
    -PasswordNeverExpires `
    -UserMayNotChangePassword
  Add-LocalGroupMember -Group 'Users' -Member $KioskUser -ErrorAction SilentlyContinue
  Write-Host "[OK] Created local Standard user '$KioskUser'." -ForegroundColor Green
} else {
  Set-LocalUser -Name $KioskUser -Password $secPwd1 -PasswordNeverExpires $true -UserMayNotChangePassword $true
  # Ensure it is in Users and NOT in Administrators
  Add-LocalGroupMember -Group 'Users' -Member $KioskUser -ErrorAction SilentlyContinue
  $isInAdmins = (Get-LocalGroupMember -Group 'Administrators' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like "*\$KioskUser" -or $_.Name -eq $KioskUser })
  if ($isInAdmins) {
    Remove-LocalGroupMember -Group 'Administrators' -Member $KioskUser
    Write-Host "[WARN] Removed '$KioskUser' from Administrators group for security." -ForegroundColor Yellow
  }
  Write-Host "[OK] Updated existing user '$KioskUser'." -ForegroundColor Green
}

$kioskSid = (New-Object System.Security.Principal.NTAccount($KioskUser)).Translate([System.Security.Principal.SecurityIdentifier]).Value
$kioskProfilePath = Ensure-ProfileInitialized -SidString $kioskSid -Username $KioskUser
Write-Host "[OK] Profile ready at: $kioskProfilePath" -ForegroundColor Green

# 4. Safety-first Per-User Shell Replacement
Write-Host 'Configuring per-user Shell Replacement (Admin keeps explorer.exe)...' -ForegroundColor Cyan

# 4a. Ensure machine-wide fallback is explorer.exe
$hklmWinlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
Ensure-RegistryPath -Path $hklmWinlogon
Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'Shell' -Value 'explorer.exe' -Type String

# 4b. Ensure current Admin user explicitly keeps explorer.exe
$hkcuWinlogon = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
Ensure-RegistryPath -Path $hkcuWinlogon
Set-ItemProperty -LiteralPath $hkcuWinlogon -Name 'Shell' -Value 'explorer.exe' -Type String

# 4c. Ensure Default profile and every other existing non-kiosk local user explicitly gets explorer.exe
$defaultHive = 'C:\Users\Default\NTUSER.DAT'
if (Test-Path -LiteralPath $defaultHive) {
  Invoke-WithUserHive -HiveDatPath $defaultHive -MountName 'EwcTempDefault' -Action {
    param($root)
    $path = "$root\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
    Ensure-RegistryPath -Path $path
    Set-ItemProperty -LiteralPath $path -Name 'Shell' -Value 'explorer.exe' -Type String
  }
}

$profileEntries = Get-ChildItem -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList' -ErrorAction SilentlyContinue
foreach ($entry in $profileEntries) {
  $sid = $entry.PSChildName
  if ($sid -notmatch '^S-1-5-21-') { continue }
  if ($sid -eq $kioskSid) { continue }
  if (Test-Path -LiteralPath "Registry::HKEY_USERS\$sid") {
    $loadedPath = "Registry::HKEY_USERS\$sid\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
    Ensure-RegistryPath -Path $loadedPath
    Set-ItemProperty -LiteralPath $loadedPath -Name 'Shell' -Value 'explorer.exe' -Type String
    continue
  }
  $otherProfile = (Get-ItemProperty -LiteralPath $entry.PSPath -Name 'ProfileImagePath' -ErrorAction SilentlyContinue).ProfileImagePath
  if ($otherProfile -and (Test-Path -LiteralPath (Join-Path $otherProfile 'NTUSER.DAT'))) {
    Invoke-WithUserHive -HiveDatPath (Join-Path $otherProfile 'NTUSER.DAT') -MountName 'EwcTempOther' -Action {
      param($root)
      $path = "$root\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
      Ensure-RegistryPath -Path $path
      Set-ItemProperty -LiteralPath $path -Name 'Shell' -Value 'explorer.exe' -Type String
    }
  }
}

# 4d. Set BoardroomKiosk's per-user Shell to EWC Boardroom and silence desktop popups/screensaver
$kioskShellCmd = "`"$AppExePath`""
Invoke-WithUserHive -HiveDatPath (Join-Path $kioskProfilePath 'NTUSER.DAT') -MountName 'EwcTempKiosk' -Action {
  param($root)
  $winlogonPath = "$root\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
  Ensure-RegistryPath -Path $winlogonPath
  Set-ItemProperty -LiteralPath $winlogonPath -Name 'Shell' -Value $kioskShellCmd -Type String

  $pushPath = "$root\Software\Microsoft\Windows\CurrentVersion\PushNotifications"
  Ensure-RegistryPath -Path $pushPath
  Set-ItemProperty -LiteralPath $pushPath -Name 'ToastEnabled' -Value 0 -Type DWord

  $desktopPath = "$root\Control Panel\Desktop"
  Ensure-RegistryPath -Path $desktopPath
  Set-ItemProperty -LiteralPath $desktopPath -Name 'ScreenSaveActive' -Value '0' -Type String
}

# 4e. Flip IniFileMapping so Windows reads Shell per-user instead of machine-wide
$iniMapPath = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\IniFileMapping\system.ini\boot'
Ensure-RegistryPath -Path $iniMapPath
Set-ItemProperty -LiteralPath $iniMapPath -Name 'Shell' -Value 'USR:Software\Microsoft\Windows NT\CurrentVersion\Winlogon' -Type String
Write-Host "[OK] Per-user Shell configured for '$KioskUser' -> $kioskShellCmd" -ForegroundColor Green

# 5. Pre-seed kiosk-config.json inside BoardroomKiosk's Roaming AppData
$kioskAppDataDir = Join-Path $kioskProfilePath 'AppData\Roaming\ewc-boardroom'
$kioskConfigFile = Join-Path $kioskAppDataDir 'kiosk-config.json'
if (-not (Test-Path -LiteralPath $kioskAppDataDir)) {
  New-Item -Path $kioskAppDataDir -ItemType Directory -Force | Out-Null
}
if (-not (Test-Path -LiteralPath $kioskConfigFile)) {
  $seedCfg = [ordered]@{
    apiBaseUrl            = 'https://ewc-api-backend-btecd5gtajbhevfx.canadaeast-01.azurewebsites.net/api'
    kioskApiKeyEnc        = ''
    kioskApiKeyPlain      = ''
    adminPin              = $adminPin
    swapDisplays          = $false
    uiZoom                = 1.0
    volume                = 85
    preferredMicLabel     = ''
    preferredSpeakerLabel = ''
    preferredCameraLabel  = ''
  } | ConvertTo-Json -Depth 4
  [IO.File]::WriteAllText($kioskConfigFile, $seedCfg, [Text.UTF8Encoding]::new($false))
  Write-Host "[OK] Seeded kiosk-config.json with Admin PIN '$adminPin'." -ForegroundColor Green
} else {
  try {
    $existingCfg = Get-Content -LiteralPath $kioskConfigFile -Raw | ConvertFrom-Json
    $existingCfg.adminPin = $adminPin
    [IO.File]::WriteAllText($kioskConfigFile, ($existingCfg | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
    Write-Host "[OK] Updated Admin PIN in existing kiosk-config.json." -ForegroundColor Green
  } catch {
    Write-Host "[WARN] Existing kiosk-config.json left untouched." -ForegroundColor Yellow
  }
}
$null = & icacls.exe $kioskAppDataDir /grant "${KioskUser}:(OI)(CI)F" /T /Q

# 6. Enable Auto-Sign-In for BoardroomKiosk
Write-Host 'Configuring Windows Auto-Sign-In...' -ForegroundColor Cyan
$pwLessPath = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device'
Ensure-RegistryPath -Path $pwLessPath
Set-ItemProperty -LiteralPath $pwLessPath -Name 'DevicePasswordLessBuildVersion' -Value 0 -Type DWord

$autologonExe = Join-Path $PSScriptRoot 'Autologon64.exe'
if (Test-Path -LiteralPath $autologonExe) {
  & $autologonExe /accepteula $KioskUser $env:COMPUTERNAME $plainPwd1
  Write-Host '[OK] Enabled Auto-Sign-In via Sysinternals Autologon64.exe (LSA-encrypted).' -ForegroundColor Green
} else {
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'AutoAdminLogon' -Value '1' -Type String
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'DefaultUserName' -Value $KioskUser -Type String
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME -Type String
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'DefaultPassword' -Value $plainPwd1 -Type String
  # ForceAutoLogon = 0 lets you hold Shift or Ctrl+Alt+Del -> Switch user to sign in as Admin
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'ForceAutoLogon' -Value '0' -Type String
  Write-Host '[OK] Enabled Auto-Sign-In via Winlogon registry.' -ForegroundColor Green
}

# Clear plaintext password variables from memory
$plainPwd1 = $null
$plainPwd2 = $null

# 7. Power, Sleep, Lock Screen & Touchscreen Edge Swipe Lockdown
Write-Host 'Applying power, lock screen, and touchscreen lockdown policies...' -ForegroundColor Cyan
$null = & powercfg.exe /change monitor-timeout-ac 0
$null = & powercfg.exe /change standby-timeout-ac 0
$null = & powercfg.exe /change hibernate-timeout-ac 0
$null = & powercfg.exe /change disk-timeout-ac 0
$null = & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 0
$null = & powercfg.exe /setactive SCHEME_CURRENT

$edgeUiPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI'
Ensure-RegistryPath -Path $edgeUiPath
Set-ItemProperty -LiteralPath $edgeUiPath -Name 'AllowEdgeSwipe' -Value 0 -Type DWord

$persPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization'
Ensure-RegistryPath -Path $persPath
Set-ItemProperty -LiteralPath $persPath -Name 'NoLockScreen' -Value 1 -Type DWord

Write-Host '[OK] Power timeouts, lock screen, and touchscreen edge swipes locked down.' -ForegroundColor Green

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  KIOSK SETUP COMPLETE' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host "  Kiosk Account : $KioskUser (Standard user, Auto-Sign-In)"
Write-Host "  Kiosk Shell   : $AppExePath"
Write-Host "  Admin PIN     : $adminPin (5-tap EWC logo to open System Admin Center)"
Write-Host ''
Write-Host '  Next Steps:' -ForegroundColor Yellow
Write-Host '  1. Reboot the PC - it will auto-sign into BoardroomKiosk and launch EWC Boardroom.'
Write-Host '  2. Tap "Open System Admin Center" (or 5-tap logo) -> paste your BOARDROOM_KIOSK_API_KEY -> Save & Reconnect.'
Write-Host '  3. Unplug the physical keyboard/mouse once verified.'
Write-Host ''
Write-Host '  Maintenance Access Later:' -ForegroundColor Cyan
Write-Host '  - Plug in a keyboard -> Ctrl+Alt+Del -> Switch user -> sign into your Admin account (full Windows desktop).'
Write-Host '  - Or run Run-Kiosk-Undo.bat as Administrator to revert all changes.'
Write-Host ''

$rebootNow = Read-Host 'Reboot this PC now to enter Kiosk Mode? (Y/N) [N]'
if ($rebootNow -match '^(y|yes)$') {
  Restart-Computer -Force
}
