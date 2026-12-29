#Requires -Version 5.1
<#
.SYNOPSIS
Start the adjacent odyssey.exe once when Star Citizen starts in this session.
.DESCRIPTION
Run without switches to watch until Ctrl+C. -Install starts the watcher now
and at sign-in for the current user. Repeat from a new folder after updating.
-Uninstall removes that shortcut and the watcher exits on its next check.
-Check validates the bundle without installing anything or launching either app.
#>
[CmdletBinding(DefaultParameterSetName = 'Watch')]
param(
    [Parameter(ParameterSetName = 'Install')][switch] $Install,
    [Parameter(ParameterSetName = 'Uninstall')][switch] $Uninstall,
    [Parameter(ParameterSetName = 'Check')][switch] $Check,
    [Parameter(ParameterSetName = 'Startup', DontShow = $true)][switch] $Startup
)
$ErrorActionPreference = 'Stop'
$executable = Join-Path $PSScriptRoot 'odyssey.exe'
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId

function Get-OdysseySessionProcessId {
    param([string] $Name)
    Get-Process -Name $Name -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $sessionId } |
        Select-Object -ExpandProperty Id
}

function Test-OdysseyLaunch {
    param([int[]] $GameIds, [int[]] $PreviousIds, [bool] $AlreadyRunning)
    if ($AlreadyRunning) { return $false }
    foreach ($gameId in $GameIds) {
        if ($gameId -notin $PreviousIds) { return $true }
    }
    return $false
}

if (-not $Uninstall -and -not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw 'Extract Watch-Odyssey.ps1 and odyssey.exe to the same folder first.'
}
if ($Check) {
    $games = @(Get-OdysseySessionProcessId -Name 'StarCitizen')
    $apps = @(Get-OdysseySessionProcessId -Name 'odyssey')
    Write-Output "Odyssey bundle found. Session $sessionId has $($games.Count) game and $($apps.Count) Odyssey processes."
    return
}

# Only the current user's Startup folder is used. The execution policy switch
# applies to this child process and cannot override Group Policy.
$folderOption = if ($Install) { 'Create' } else { 'DoNotVerify' }
$startupDir = [Environment]::GetFolderPath('Startup', $folderOption)
if (-not $startupDir) { throw 'Cannot locate the current user Startup folder.' }
$shortcutPath = Join-Path $startupDir 'Odyssey game watcher.lnk'
$description = 'Start Odyssey when Star Citizen launches'
$engine = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}" -Startup' -f $PSCommandPath
$stamp = [System.IO.File]::GetLastWriteTimeUtc($shortcutPath)

if ($Install -or $Uninstall -or $Startup) {
    $exists = [System.IO.File]::Exists($shortcutPath)
    if (-not $exists -and -not $Install) { return }
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    if ($exists -and $shortcut.Description -ne $description) {
        throw "Another shortcut already uses $shortcutPath. No changes made."
    }
    if ($Uninstall) {
        Remove-Item -LiteralPath $shortcutPath
        Write-Output 'Odyssey watcher removed. Running apps stay open.'
        return
    }
    if ($Install) {
        $shortcut.TargetPath = $engine
        $shortcut.Arguments = $arguments
        $shortcut.WorkingDirectory = $PSScriptRoot
        $shortcut.Description = $description
        $shortcut.IconLocation = "$executable,0"
        $shortcut.Save()
        Start-Process -FilePath $engine -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
        Write-Output "Odyssey watcher installed for this user. Watching from $PSScriptRoot"
        return
    }
    # An obsolete shortcut may already have launched while an update ran.
    if ($shortcut.Arguments -ne $arguments) { return }
}

# Only one watcher per user and desktop session. A replacement waits briefly
# for the previous version to see its shortcut was changed or removed.
$userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex = [System.Threading.Mutex]::new($false, "Local\Odyssey.GameWatcher.$userSid")
$owned = $false
try {
    try {
        $owned = $mutex.WaitOne(7500)
    } catch [System.Threading.AbandonedMutexException] {
        $owned = $true
    }
    if (-not $owned) {
        Write-Output 'An Odyssey watcher is already running in this Windows session.'
        return
    }
    $previous = @()
    while ([System.IO.File]::GetLastWriteTimeUtc($shortcutPath) -eq $stamp) {
        $games = @(Get-OdysseySessionProcessId -Name 'StarCitizen')
        if ($games.Count -gt 0) {
            $running = @(Get-OdysseySessionProcessId -Name 'odyssey').Count -gt 0
            if (Test-OdysseyLaunch -GameIds $games -PreviousIds $previous -AlreadyRunning $running) {
                Start-Process -FilePath $executable -ArgumentList '--background' -WorkingDirectory $PSScriptRoot
            }
        }
        # Respect a manual close until the next game process starts.
        $previous = $games
        Start-Sleep -Seconds 3
    }
} finally {
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
