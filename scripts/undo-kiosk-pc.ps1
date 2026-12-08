<#
.SYNOPSIS
  Reverts all EWC Boardroom Kiosk lockdown changes and restores normal Windows desktop behavior.

.NOTES
  Run as Administrator from your Admin account (or double-click Run-Kiosk-Undo.bat).
#>

[CmdletBinding()]
param(
  [string]$KioskUser = 'BoardroomKiosk'
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Invoke-WithUserHive {
  param(
    [Parameter(Mandatory)][string]$HiveDatPath,
    [Parameter(Mandatory)][string]$MountName,
    [Parameter(Mandatory)][scriptblock]$Action
  )

  $regMount = "HKU\$MountName"
  $psMount = "Registry::HKEY_USERS\$MountName"
  $loaded = $false

  try {
    $null = & reg.exe load $regMount $HiveDatPath 2>&1
    if ($LASTEXITCODE -eq 0) {
      $loaded = $true
      & $Action $psMount
    }
  }
  finally {
    if ($loaded) {
      [GC]::Collect()
      [GC]::WaitForPendingFinalizers()
      Start-Sleep -Milliseconds 250
      $null = & reg.exe unload $regMount 2>&1
    }
  }
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  EWC Boardroom Kiosk - Restore Normal Windows Desktop' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

if (-not (Test-IsAdmin)) {
  Write-Host 'ERROR: Please run this script as Administrator (or use Run-Kiosk-Undo.bat).' -ForegroundColor Red
  exit 1
}

# 1. Restore system-wide Shell mapping to explorer.exe
$iniMapPath = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\IniFileMapping\system.ini\boot'
if (Test-Path -LiteralPath $iniMapPath) {
  Set-ItemProperty -LiteralPath $iniMapPath -Name 'Shell' -Value 'SYS:Microsoft\Windows NT\CurrentVersion\Winlogon' -Type String
}

$hklmWinlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
if (Test-Path -LiteralPath $hklmWinlogon) {
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'Shell' -Value 'explorer.exe' -Type String

  # 2. Disable Auto-Sign-In
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'AutoAdminLogon' -Value '0' -Type String
  Remove-ItemProperty -LiteralPath $hklmWinlogon -Name 'DefaultPassword' -ErrorAction SilentlyContinue
  Remove-ItemProperty -LiteralPath $hklmWinlogon -Name 'ForceAutoLogon' -ErrorAction SilentlyContinue
  Set-ItemProperty -LiteralPath $hklmWinlogon -Name 'DefaultUserName' -Value '' -Type String
}
Write-Host '[OK] Restored Windows Explorer shell mapping and disabled Auto-Sign-In.' -ForegroundColor Green

# 3. Restore BoardroomKiosk's per-user Shell to explorer.exe if profile exists
$kioskAccount = Get-LocalUser -Name $KioskUser -ErrorAction SilentlyContinue
if ($kioskAccount) {
  $kioskSid = $kioskAccount.SID.Value
  if (Test-Path -LiteralPath "Registry::HKEY_USERS\$kioskSid") {
    $loadedPath = "Registry::HKEY_USERS\$kioskSid\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
    if (Test-Path -LiteralPath $loadedPath) {
      Set-ItemProperty -LiteralPath $loadedPath -Name 'Shell' -Value 'explorer.exe' -Type String
    }
  } else {
    $profileKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$kioskSid"
    $kioskProfile = (Get-ItemProperty -LiteralPath $profileKey -Name 'ProfileImagePath' -ErrorAction SilentlyContinue).ProfileImagePath
    if ($kioskProfile -and (Test-Path -LiteralPath (Join-Path $kioskProfile 'NTUSER.DAT'))) {
      Invoke-WithUserHive -HiveDatPath (Join-Path $kioskProfile 'NTUSER.DAT') -MountName 'EwcUndoKiosk' -Action {
        param($root)
        $path = "$root\Software\Microsoft\Windows NT\CurrentVersion\Winlogon"
        if (Test-Path -LiteralPath $path) {
          Set-ItemProperty -LiteralPath $path -Name 'Shell' -Value 'explorer.exe' -Type String
        }
      }
    }
  }
  Write-Host "[OK] Restored explorer.exe shell for '$KioskUser'." -ForegroundColor Green
}

# 4. Re-enable Edge Swipe and Lock Screen policies
$edgeUiPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI'
Remove-ItemProperty -LiteralPath $edgeUiPath -Name 'AllowEdgeSwipe' -ErrorAction SilentlyContinue

$persPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization'
Remove-ItemProperty -LiteralPath $persPath -Name 'NoLockScreen' -ErrorAction SilentlyContinue

# 5. Restore default AC power timeouts (15m display, 30m standby)
$null = & powercfg.exe /change monitor-timeout-ac 15
$null = & powercfg.exe /change standby-timeout-ac 30
$null = & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 1
$null = & powercfg.exe /setactive SCHEME_CURRENT
Write-Host '[OK] Re-enabled edge swipes, lock screen, and normal power settings.' -ForegroundColor Green

# 6. Optional account deletion
if ($kioskAccount) {
  Write-Host ''
  $delUser = Read-Host "Also delete local user account '$KioskUser'? (Y/N) [N]"
  if ($delUser -match '^(y|yes)$') {
    Remove-LocalUser -Name $KioskUser
    Write-Host "[OK] Deleted local user '$KioskUser'." -ForegroundColor Green
  } else {
    Write-Host "Kept local user '$KioskUser'." -ForegroundColor Yellow
  }
}

Write-Host ''
Write-Host 'Restore complete. Reboot the PC for all changes to take effect.' -ForegroundColor Green
Write-Host ''
