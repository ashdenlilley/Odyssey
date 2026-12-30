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
    param([int] $ExpectedDevices = 0)
    # Include unplugged devices. Never remove other shares or change policy.
    foreach ($key in 'Devices', 'Policy') {
        $expected = if ($key -eq 'Devices') { $ExpectedDevices } else { 0 }
        if ((Get-Item -LiteralPath "HKLM:\SOFTWARE\usbipd-win\$key").SubKeyCount -ne $expected) {
            throw "Unexpected usbipd $key entries. Inspect usbipd state. Leave existing shares and blocks alone."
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
    if ($profiles.Count -ne 3 -or @($profiles | Where-Object { [string]$_.Enabled -notin 'True', '1' }).Count) {
        throw 'All Windows Firewall profiles must already be enabled.'
    }
    foreach ($profile in $profiles) {
        if ([string]$profile.AllowLocalFirewallRules -in 'False', '0') {
            throw "Windows policy blocks local firewall rules on $($profile.Name). Keep Windows touch selected."
        }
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

# Compare the exact network scope by endpoint, independent of IPv6 formatting
# and range order. Never accept a subset, an alias or an additional exception.
function ConvertTo-OdysseyRanges {
    param([string[]] $Ranges)
    $pairs = foreach ($pair in (($Ranges -join ',') -split ',')) {
        $ends = @($pair -split '-')
        if ($ends.Count -ne 2 -or $pair -match '[^a-f0-9:.\s-]') { return 'invalid' }
        $addresses = foreach ($end in $ends) {
            try { [Net.IPAddress]::Parse($end.Trim()).ToString() } catch { return 'invalid' }
        }
        $addresses -join '-'
    }
    ($pairs | Sort-Object) -join ','
}

function Get-OdysseyBlockIssues {
    param($Rule, $App, $Port, $Address)
    if ([string]$Rule.Enabled -notin 'True', '1') { "Enabled=[$($Rule.Enabled)]" }
    if ([string]$Rule.Action -notin 'Block', '4') { "Action=[$($Rule.Action)]" }
    if ([string]$Rule.Direction -notin 'Inbound', '1') { "Direction=[$($Rule.Direction)]" }
    $profiles = if ($Rule.PSObject.Properties['Profile']) { $Rule.Profile } else { $Rule.Profiles }
    $names = (($profiles -join ',') -split ',\s*' | Sort-Object) -join ','
    if ($names -notin 'Any', '0', '7', 'Domain,Private,Public') { "Profile=[$names]" }
    if ([string]$Rule.PrimaryStatus -notin 'OK', '1') { "PrimaryStatus=[$($Rule.PrimaryStatus)]" }
    # NetSecurity displays Enforced / ProfileInactive. The underlying CIM
    # values are Full (1) / InactiveProfile (5). Require positive enforcement.
    $states = @(($Rule.EnforcementStatus -join ',') -split ',\s*')
    $applied = @($states | Where-Object { $_ -in 'Enforced', 'Full', '1' })
    $inactive = @($states | Where-Object { $_ -in 'ProfileInactive', 'InactiveProfile', '5' })
    if (!$applied.Count -or $applied.Count + $inactive.Count -ne $states.Count) {
        "EnforcementStatus=[$($states -join ', ')] (need Enforced)"
    }
    $path = [string]$App.Program
    if ($path -ine $usbipd -and $path -ine '%ProgramFiles%\usbipd-win\usbipd.exe') { "Program=[$path]" }
    if ([string]$Port.Protocol -notin 'TCP', '6') { "Protocol=[$($Port.Protocol)]" }
    if (($Port.LocalPort -join ',') -ne '3240') { "LocalPort=[$($Port.LocalPort)]" }
    if (($Port.RemotePort -join ',') -ne 'Any') { "RemotePort=[$($Port.RemotePort)]" }
    if (($Address.LocalAddress -join ',') -ne 'Any') { "LocalAddress=[$($Address.LocalAddress)]" }
    if ((ConvertTo-OdysseyRanges $Address.RemoteAddress) -ne (ConvertTo-OdysseyRanges $remoteRanges)) {
        "RemoteAddress=[$($Address.RemoteAddress -join ', ')]"
    }
}

function Assert-OdysseyBlock {
    param([string] $ExpectedDescription)
    Assert-OdysseyFirewall
    # The persistent store can be updated before all effective filters are
    # visible. Retry reads only. Never retry a bind or change a firewall policy.
    for ($attempt = 1; $attempt -le 5; $attempt++) {
        try {
            $rules = @(Get-NetFirewallRule -PolicyStore ActiveStore -Name $ruleName)
            if ($rules.Count -ne 1) { throw "ActiveStore rule count=[$($rules.Count)]" }
            $rule = $rules[0]
            if ($rule.DisplayName -ne $ruleLabel -or $rule.Description -ne $ExpectedDescription) {
                throw 'ActiveStore rule identity or binding does not match the saved Edge.'
            }
            $apps = @($rule | Get-NetFirewallApplicationFilter)
            $ports = @($rule | Get-NetFirewallPortFilter)
            $addresses = @($rule | Get-NetFirewallAddressFilter)
            if ($apps.Count -ne 1 -or $ports.Count -ne 1 -or $addresses.Count -ne 1) {
                throw "Filter counts (expected one each) Program=$($apps.Count) Port=$($ports.Count) Address=$($addresses.Count)"
            }
            $issues = @(Get-OdysseyBlockIssues $rule $apps[0] $ports[0] $addresses[0])
            if ($issues.Count) { throw ($issues -join ' / ') }
            return
        } catch {
            if ($attempt -eq 5) { throw "Firewall check failed for $ruleName. $($_.Exception.Message)" }
            Start-Sleep -Milliseconds 350
        }
    }
}

function Test-OdysseyLoopback {
    $tcp = [Net.Sockets.TcpClient]::new()
    try { $tcp.Connect('127.0.0.1', 3240) } finally { $tcp.Dispose() }
}

function Get-OdysseyBoundEdge {
    param([string] $DeviceId, [string] $ExpectedBinding)
    Assert-OdysseyDedicatedServer -ExpectedDevices 1
    $bound = @(Get-OdysseyUsbDevices | Where-Object { $_.PersistedGuid })
    if ($bound.Count -ne 1 -or $bound[0].InstanceId -ne $DeviceId -or $bound[0].BusId -ne $BusId -or
        $bound[0].IsForced -or $bound[0].ClientIPAddress) {
        throw 'Could not verify the selected share. Close Odyssey and inspect usbipd state before continuing.'
    }
    $id = ([guid]$bound[0].PersistedGuid).ToString('D')
    if ($ExpectedBinding -and $id -ne $ExpectedBinding) { throw 'USB share ID changed. No existing binding will be replaced.' }
    $id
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
    $choice = Read-Host 'S = Set up or recheck this Edge, U = Undo, Enter = Cancel'
    if ($choice -notin 'S', 'U') { return }
    if ($choice -eq 'S') {
        $operation = '-Setup'
        $available = @($edges | Where-Object { $_.BusId -and -not $_.ClientIPAddress -and -not $_.IsForced })
        if (-not $available.Count) {
            throw 'No available Edge. Close Odyssey and check the USB cable.'
        }
        $prompt = 'Enter the BUSID of the Edge'
        if ($available.Count -eq 1) { $prompt += " [Enter for $($available[0].BusId)]" }
        $selected = Read-Host $prompt
        if (-not $selected -and $available.Count -eq 1) { $selected = $available[0].BusId }
        if ($selected -notin $available.BusId) { throw 'Choose a BUSID from the connected, available devices.' }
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
        Write-Host "USB setup verified for $selected. Direct touch starts in Odyssey."
        Write-Host 'Pin the Edge in Settings > Enforce display. Open Settings > Touch input.'
        Write-Host 'Test, touch and lift, then click Keep Edge Direct with your mouse.'
        Write-Host 'Tap the grid again. Check for Edge Direct active and a rising contact count.'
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
$record = $null
if ($existing.Count -or $Undo) {
    if ($existing.Count -ne 1 -or $existing[0].DisplayName -ne $ruleLabel) {
        throw 'No unique matching Odyssey rule found. No changes made.'
    }
    $record = Read-OdysseyRuleDescription -Text $existing[0].Description
    $instance = $record.DeviceId
}
if ($Setup) {
    $verifyOnly = $record -and $record.Binding -ne 'pending'
    if ($record -and !$existing[0].Description.StartsWith('Odyssey Edge Direct v2 / ')) {
        throw 'Older setup detected. Use Undo for the original BUSID before setting up again.'
    }
    if ($verifyOnly) {
        $share = Get-OdysseyBoundEdge $instance $record.Binding
        $action = 'Verify the saved Edge share and its firewall block without rebinding'
    } else {
        $current = (Get-OdysseyUnsharedEdge).InstanceId
        if ($record -and $current -ne $instance) { throw 'A different Edge owns this block. No changes made.' }
        $instance = $current
        $action = if ($record) { 'Recheck the retained firewall block before sharing this Edge locally' }
                  else { 'Block inbound network access to usbipd and share only this device locally' }
    }
    Assert-OdysseyFirewall
} else {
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
if (!$record) { New-NetFirewallRule @block | Out-Null }
$stage = if ($verifyOnly) { 'Existing USB share' } else { 'Before USB sharing' }
try {
    if ($record) {
        $saved = @(Get-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName)
        if ($saved.Count -ne 1 -or $saved[0].DisplayName -ne $ruleLabel -or
            $saved[0].Description -ne $existing[0].Description) { throw 'The saved block changed during confirmation.' }
    }
    $description = if ($record) { $existing[0].Description } else { $block.Description }
    Assert-OdysseyBlock $description
    Test-OdysseyLoopback
    if (!$verifyOnly) {
        if ((Get-OdysseyUnsharedEdge).InstanceId -ne $instance) { throw 'The device changed during setup.' }
        $stage = 'USB sharing attempted'
        & $usbipd bind --busid $BusId
        if ($LASTEXITCODE -ne 0) { throw 'usbipd could not share this device.' }
        $share = Get-OdysseyBoundEdge $instance
        $description = Get-OdysseyRuleDescription -DeviceId $instance -Binding $share
        Set-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName -Description $description
        $stage = 'After USB sharing'
        Assert-OdysseyBlock $description
    }
    $null = Get-OdysseyBoundEdge $instance $share
    Write-Output "USB setup verified for $BusId. Open Odyssey and check Settings > Touch input to confirm direct touch."
} catch {
    Write-Warning "$stage. Setup incomplete. Leave the Odyssey block in place. Do not share manually."
    if ($stage -ne 'Before USB sharing') {
        Write-Warning "Close Odyssey. Use Undo for $BusId to stop sharing. See docs/edge-direct.md for interrupted setup."
    }
    throw
}
