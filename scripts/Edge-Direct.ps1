#Requires -Version 5.1
<#
.SYNOPSIS
Inspect Xeneon Edge USB candidates. No changes without an explicit operation.
.DESCRIPTION
Use -Install for the bundled MSI, or -DownloadInstall for the official release.
Both installers are interactive. Neither shares a device.
Use -Configure for the Start menu setup and removal guide.
For a dedicated installation of usbipd-win. Setup and undo require a BUSID,
administrator rights and interactive confirmation. Close Odyssey first.
See docs/edge-direct.md for testing, security considerations and recovery.
#>
[CmdletBinding(DefaultParameterSetName = 'Inspect', SupportsShouldProcess)]
param(
    [Parameter(Mandatory, ParameterSetName = 'Configure')][switch] $Configure,
    [Parameter(Mandatory, ParameterSetName = 'Install')][switch] $Install,
    [Parameter(Mandatory, ParameterSetName = 'DownloadInstall')][switch] $DownloadInstall,
    [Parameter(Mandatory, ParameterSetName = 'Setup')][switch] $Setup,
    [Parameter(Mandatory, ParameterSetName = 'Undo')][switch] $Undo,
    [Parameter(ParameterSetName = 'Setup', DontShow = $true)]
    [Parameter(ParameterSetName = 'Undo', DontShow = $true)]
    [switch] $PauseOnError,
    [Parameter(Mandatory, ParameterSetName = 'Setup')]
    [Parameter(Mandatory, ParameterSetName = 'Undo')]
    [ValidatePattern('^[1-9][0-9]{0,4}-[1-9][0-9]{0,4}$')][string] $BusId
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
trap {
    # The elevated child runs in a separate console. Preserve failure details.
    if ($PauseOnError -or $Configure) {
        Write-Warning $_.Exception.Message
        [void](Read-Host 'Press Enter to close')
        exit 1
    }
    break
}
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitProcess) {
    throw 'Use 64-bit Windows PowerShell.'
}
$usbipd = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'usbipd-win\usbipd.exe'
$edgeId = '^USB\\VID_27C0&PID_0859\\[^\\|]+$'
$ruleName = "Odyssey.EdgeDirect.$BusId"
$ruleLabel = "Odyssey Edge Direct ($BusId)"
# Exclude 127.0.0.1 and ::1 from the block. A separate allow rule cannot
# override a Windows Firewall block. The remaining IPv6 address :: is unspecified.
$remoteRanges = @('0.0.0.0-127.0.0.0', '127.0.0.2-255.255.255.255', '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')

# MS-FASP FW_RULE forbids pipes in wszDescription. Both the initial block
# and the final binding must use the same reversible, firewall-safe format.
function Get-OdysseyRuleDescription {
    param([string] $DeviceId, [string] $Binding)
    if ($DeviceId -notmatch $edgeId -or $DeviceId -match '[\r\n]| / ') {
        throw 'Invalid Edge device identifier. No firewall change made.'
    }
    if ($Binding -ne 'pending') { $Binding = ([guid]$Binding).ToString('D') }
    "Odyssey Edge Direct v2 / $DeviceId / $Binding"
}

function Read-OdysseyRuleDescription {
    param([string] $Text)
    # Accept the previous format only for removing a pre-existing rule.
    if ($Text.StartsWith('Odyssey Edge Direct v1|')) {
        $fields = @($Text -split '\|')
    } elseif ($Text.StartsWith('Odyssey Edge Direct v2 / ')) {
        $fields = @($Text -split ' / ')
    } else {
        throw 'Unrecognised Odyssey rule. No changes made.'
    }
    if ($fields.Count -ne 3 -or $fields[1] -notmatch $edgeId -or $Text -match '[\r\n]' -or
        ($fields[2] -ne 'pending' -and $fields[2] -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) {
        throw 'Unrecognised Odyssey rule. No changes made.'
    }
    [pscustomobject]@{ DeviceId = $fields[1]; Binding = $fields[2] }
}

function Get-OdysseyUsbDevices {
    $json = & $usbipd state
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect usbipd state.' }
    $state = ($json -join [Environment]::NewLine) | ConvertFrom-Json
    if ($null -eq $state.Devices) { throw 'Unrecognised usbipd state.' }
    $state.Devices
}

function Assert-OdysseyDedicatedServer {
    # Include unplugged devices. Never remove other shares or change policy.
    foreach ($key in 'Devices', 'Policy') {
        if ((Get-Item -LiteralPath "HKLM:\SOFTWARE\usbipd-win\$key").SubKeyCount -ne 0) {
            throw "Existing usbipd $key entries. Use a dedicated installation with no shares or policies."
        }
    }
}

function Get-OdysseyUnsharedEdge {
    Assert-OdysseyDedicatedServer
    $matchesAtPort = @(Get-OdysseyUsbDevices | Where-Object { $_.BusId -eq $BusId })
    if ($matchesAtPort.Count -ne 1 -or $matchesAtPort[0].InstanceId -notmatch $edgeId) {
        throw "BUSID $BusId must identify exactly one connected USB device with ID 27c0:0859."
    }
    $device = $matchesAtPort[0]
    if ($device.PersistedGuid -or $device.ClientIPAddress -or $device.IsForced) {
        throw 'This device is already in use or shared. No existing binding will be replaced.'
    }
    $device
}

function Assert-OdysseyFirewallProfiles {
    $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore)
    if ($profiles.Count -ne 3 -or @($profiles | Where-Object { $_.Enabled -ne 'True' }).Count) {
        throw 'All Windows Firewall profiles must already be enabled.'
    }
}

function Assert-OdysseyFirewall {
    Assert-OdysseyFirewallProfiles
    $service = Get-CimInstance -ClassName Win32_Service -Filter "Name='usbipd'"
    if ($service.State -ne 'Running' -or (Get-Process -Id $service.ProcessId).Path -ne $usbipd) {
        throw 'Expected the standard usbipd service to be running from Program Files.'
    }
    $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 3240)
    if (-not $listeners.Count -or @($listeners | Where-Object { $_.OwningProcess -ne $service.ProcessId }).Count) {
        throw 'TCP port 3240 must belong to the usbipd service.'
    }
}

function Assert-OdysseyBlock {
    Assert-OdysseyFirewall
    $rule = Get-NetFirewallRule -PolicyStore ActiveStore -Name $ruleName
    $app = $rule | Get-NetFirewallApplicationFilter
    $port = $rule | Get-NetFirewallPortFilter
    $address = $rule | Get-NetFirewallAddressFilter
    if ($rule.Enabled -ne 'True' -or $rule.Action -ne 'Block' -or $rule.Direction -ne 'Inbound' -or
        $rule.Profile -ne 'Any' -or $rule.PrimaryStatus -ne 'OK' -or $rule.EnforcementStatus -notcontains 'Full' -or
        $app.Program -ne $usbipd -or $port.Protocol -ne 'TCP' -or ($port.LocalPort -join ',') -ne '3240' -or
        ($address.LocalAddress -join ',') -ne 'Any' -or
        (Compare-Object -ReferenceObject $remoteRanges -DifferenceObject @($address.RemoteAddress))) {
        throw 'Windows Firewall did not confirm an active inbound USB/IP block. Do not share the device.'
    }
}

function Install-OdysseyUsbServer {
    param([string] $MsiPath)
    $expected = '1c984914aec944de19b64eff232421439629699f8138e3ddc29301175bc6d938'
    # Hold the verified file open for reading throughout Windows Installer.
    $package = [IO.File]::Open($MsiPath, 'Open', 'Read', 'Read')
    try {
        if ((Get-FileHash -LiteralPath $MsiPath -Algorithm SHA256).Hash -ne $expected) {
            throw 'Unexpected usbipd-win installer hash. Do not run this package.'
        }
        $signature = Get-AuthenticodeSignature -LiteralPath $MsiPath
        if ($signature.Status -ne 'Valid' -or -not $signature.SignerCertificate) {
            throw 'Windows could not verify the usbipd-win installer signature.'
        }
        Write-Host "Verified usbipd-win 5.3.0 x64 signed by $($signature.SignerCertificate.Subject)"
        Write-Host 'The MSI adds a driver, service and subnet firewall exception. Leave all USB devices unshared until -Setup.'
        $engine = Join-Path ([Environment]::SystemDirectory) 'msiexec.exe'
        $arguments = '/i "{0}" /norestart' -f $MsiPath
        $installation = Start-Process -FilePath $engine -ArgumentList $arguments -Verb RunAs -Wait -PassThru
        return $installation.ExitCode
    } finally {
        $package.Dispose()
    }
}

if ($Install -or $DownloadInstall) {
    $service = Get-CimInstance -ClassName Win32_Service -Filter "Name='usbipd'"
    $installed = Test-Path -LiteralPath $usbipd -PathType Leaf
    if ($installed -and $service -and (Get-Item -LiteralPath $usbipd).VersionInfo.FileMajorPart -eq 5) {
        Write-Output 'usbipd-win 5.x is already installed. No changes made.'
        exit 0
    }
    if ($installed -or $service -or (Test-Path -LiteralPath 'HKLM:\SOFTWARE\usbipd-win')) {
        throw 'Existing usbipd-win installation or settings. No upgrade or changes attempted.'
    }
    Assert-OdysseyFirewallProfiles
    $filename = 'usbipd-win_5.3.0_x64.msi'
    $source = Join-Path $PSScriptRoot "Edge-Direct\$filename"
    if ($DownloadInstall) {
        $source = "https://github.com/dorssel/usbipd-win/releases/download/v5.3.0/$filename"
    }
    if (-not $PSCmdlet.ShouldProcess($source, 'Verify and open the interactive Windows installer')) { return }
    $temporary = $null
    try {
        if ($DownloadInstall) {
            $folder = Join-Path ([IO.Path]::GetTempPath()) ("Odyssey-" + [guid]::NewGuid().ToString('N'))
            $temporary = New-Item -ItemType Directory -Path $folder
            $msi = Join-Path $temporary.FullName $filename
            $previousTls = [Net.ServicePointManager]::SecurityProtocol
            try {
                [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
                Invoke-WebRequest -UseBasicParsing -Uri $source -OutFile $msi -TimeoutSec 180 -MaximumRedirection 5
            } finally {
                [Net.ServicePointManager]::SecurityProtocol = $previousTls
            }
        } else {
            $msi = $source
        }
        $code = Install-OdysseyUsbServer -MsiPath $msi
    } finally {
        if ($temporary) {
            if (Test-Path -LiteralPath $msi -PathType Leaf) {
                Remove-Item -LiteralPath $msi -ErrorAction Continue
            }
            # Never recursively delete an unexpected file in the temporary folder.
            try { [IO.Directory]::Delete($temporary.FullName) } catch { Write-Warning $_.Exception.Message }
        }
    }
    if ($code -eq 3010) {
        Write-Output 'Restart Windows before setup. No USB devices were shared by this helper.'
    } elseif ($code -eq 0) {
        Assert-OdysseyDedicatedServer
        Write-Output 'Installation finished. Run this helper with no switches to identify the Edge.'
    } else {
        Write-Warning "Windows Installer exited with code $code."
    }
    exit $code
}

if ($Configure) {
    Write-Host 'Odyssey | Edge Direct (Beta)'
    Write-Host 'Close Odyssey. Keep a physical mouse connected. No changes until you confirm.'
    if (-not (Test-Path -LiteralPath $usbipd -PathType Leaf)) {
        throw 'Install usbipd-win first. See docs/edge-direct.md in your Odyssey folder.'
    }
    $edges = @(Get-OdysseyUsbDevices | Where-Object { $_.InstanceId -match $edgeId })
    if ($edges.Count) {
        $edges | Format-Table BusId, Description, InstanceId -AutoSize -Wrap | Out-Host
    } else {
        Write-Host 'No matching Edge controller (27c0:0859) is visible. You can still undo an earlier setup.'
    }
    $choice = Read-Host 'S = Set up this Edge, U = Undo, Enter = Cancel'
    if ($choice -notin 'S', 'U') { return }
    if ($choice -eq 'S') {
        $operation = '-Setup'
        $available = @($edges | Where-Object { $_.BusId -and -not $_.PersistedGuid -and -not $_.IsForced })
        if (-not $available.Count) {
            throw 'No unshared Edge available. Check the USB cable and previous setup.'
        }
        $prompt = 'Enter the BUSID of the Edge'
        if ($available.Count -eq 1) { $prompt += " [Enter for $($available[0].BusId)]" }
        $selected = Read-Host $prompt
        if (-not $selected -and $available.Count -eq 1) { $selected = $available[0].BusId }
        if ($selected -notin $available.BusId) { throw 'Choose a BUSID from the connected, unshared devices.' }
    } else {
        $operation = '-Undo'
        $selected = Read-Host 'Enter the original BUSID used for setup'
    }
    if ($selected -notmatch '\A[1-9][0-9]{0,4}-[1-9][0-9]{0,4}\z') { throw 'Invalid USB bus ID.' }
    if (-not $PSCmdlet.ShouldProcess($selected, 'Open an administrator confirmation window')) { return }
    # Only the fixed operation name and validated numbers cross the UAC boundary.
    $engine = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
    # Match the launcher's process-only policy for local files. Group Policy still applies.
    $arguments = '-NoProfile -ExecutionPolicy RemoteSigned -File "{0}" {1} -BusId {2} -PauseOnError' -f $PSCommandPath, $operation, $selected
    $child = Start-Process -FilePath $engine -ArgumentList $arguments -Verb RunAs -Wait -PassThru
    if ($child.ExitCode -ne 0) { throw 'Operation did not finish. See docs/edge-direct.md for recovery.' }
    if ($choice -eq 'S') {
        Write-Host 'Ready. Pin the Edge in Odyssey and select Touch input > Test Edge Direct.'
    } else {
        Write-Host 'Odyssey sharing and its firewall block have been removed.'
    }
    [void](Read-Host 'Press Enter to close')
    return
}

if (-not (Test-Path -LiteralPath $usbipd -PathType Leaf)) {
    if ($Setup -or $Undo) { throw 'Missing usbipd-win at the default path. No changes made.' }
    Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match $edgeId } | Format-List FriendlyName, InstanceId
    Write-Output 'Read-only inspection. To install the bundled usbipd-win package, use -Install.'
    return
}

if (-not ($Setup -or $Undo)) {
    $devices = @(Get-OdysseyUsbDevices)
    $edges = @($devices | Where-Object { $_.InstanceId -match $edgeId })
    if ($edges.Count) {
        $edges | Format-List BusId, Description, InstanceId, PersistedGuid, ClientIPAddress, IsForced
    } else {
        Write-Output 'No matching USB controller (27c0:0859) found.'
    }
    Write-Output 'Read-only inspection. Confirm the BUSID by disconnecting and reconnecting the Edge.'
    return
}

$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run setup or undo in 64-bit Windows PowerShell as administrator.'
}
$existing = @(Get-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName -ErrorAction SilentlyContinue)
if ($Setup) {
    if ($existing.Count) { throw 'An Odyssey block already exists for this BUSID. Check the existing setup or undo it first.' }
    $instance = (Get-OdysseyUnsharedEdge).InstanceId
    Assert-OdysseyFirewall
    $action = 'Block inbound network access to usbipd and share only this device locally'
} else {
    if ($existing.Count -ne 1 -or $existing[0].DisplayName -ne $ruleLabel) {
        throw 'No matching Odyssey rule found. No changes made.'
    }
    $record = Read-OdysseyRuleDescription -Text $existing[0].Description
    $instance = $record.DeviceId
    $action = 'Remove the matching Odyssey share and its inbound block'
}
if (-not $PSCmdlet.ShouldProcess("$BusId  $instance", $action)) { return }
Write-Output "$action. BUSID $BusId  $instance"
Write-Output 'Keep all USB connections unchanged until this finishes.'
if ((Read-Host "Type the exact BUSID $BusId to confirm") -cne $BusId) {
    throw 'Cancelled. No changes made.'
}

if ($Undo) {
    # Target the original share GUID even if the Edge moved or was unplugged.
    if ($record.Binding -ne 'pending') {
        $share = $record.Binding
        $owned = @(Get-OdysseyUsbDevices | Where-Object { $_.PersistedGuid -eq $share })
        if ($owned.Count) {
            if ($owned.Count -ne 1 -or $owned[0].InstanceId -ne $instance -or
                $owned[0].IsForced -or $owned[0].ClientIPAddress) {
                throw 'Share changed or still attached. Close Odyssey and retry. Network block retained.'
            }
            & $usbipd unbind --guid $share
            if ($LASTEXITCODE -ne 0) { throw 'Could not unshare the device. Network block retained.' }
        }
    }
    Assert-OdysseyDedicatedServer
    Remove-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName
    Write-Output 'Odyssey sharing and its network block removed. Original firewall rules unchanged.'
    return
}

# An explicit block takes precedence over the installer's subnet allow rule.
# Test local access after the block. Never weaken it to make a connection.
$block = @{
    PolicyStore = 'PersistentStore'
    Name = $ruleName
    DisplayName = $ruleLabel
    Description = Get-OdysseyRuleDescription -DeviceId $instance -Binding 'pending'
    Direction = 'Inbound'
    Action = 'Block'
    Enabled = 'True'
    Profile = 'Any'
    Program = $usbipd
    Protocol = 'TCP'
    LocalPort = 3240
    RemoteAddress = $remoteRanges
}
New-NetFirewallRule @block | Out-Null
try {
    Assert-OdysseyBlock
    $tcp = [Net.Sockets.TcpClient]::new()
    try { $tcp.Connect('127.0.0.1', 3240) } finally { $tcp.Dispose() }
    if ((Get-OdysseyUnsharedEdge).InstanceId -ne $instance) {
        throw 'The device changed during setup.'
    }
    & $usbipd bind --busid $BusId
    if ($LASTEXITCODE -ne 0) { throw 'usbipd could not share this device.' }
    $bound = @(Get-OdysseyUsbDevices | Where-Object { $_.PersistedGuid })
    if ($bound.Count -ne 1 -or $bound[0].InstanceId -ne $instance -or $bound[0].BusId -ne $BusId -or
        $bound[0].IsForced -or $bound[0].ClientIPAddress) {
        throw 'Could not verify the selected share. Inspect usbipd state before continuing.'
    }
    $share = ([guid]$bound[0].PersistedGuid).ToString('D')
    $description = Get-OdysseyRuleDescription -DeviceId $instance -Binding $share
    Set-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName -Description $description
    Assert-OdysseyBlock
    Write-Output 'Ready. Open Odyssey as your normal user and select Test Edge Direct.'
} catch {
    Write-Warning "Setup incomplete. The Odyssey block was retained. See docs/edge-direct.md and use -Undo -BusId $BusId."
    throw
}
