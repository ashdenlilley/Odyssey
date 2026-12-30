#Requires -Version 5.1
# Run the helper's setup path against an in-memory USB service and rule store.
param([string] $Helper = "$PSScriptRoot/Edge-Direct.ps1")
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$tokens = $null
$errors = $null
$tree = [System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path -LiteralPath $Helper).Path, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw ($errors | Out-String) }

# Skip the installer, UAC, platform checks and interactive launcher. Include
# the production identity, share validation and confirmation logic unchanged.
$BusId = '7-4'
$usbipd = 'Invoke-FakeUsbipd'
$Setup = $true
$Undo = $false
$start = $null
foreach ($node in $tree.EndBlock.Statements) {
    if ($node -is [System.Management.Automation.Language.FunctionDefinitionAst]) {
        . ([scriptblock]::Create($node.Extent.Text))
    } elseif ($node -is [System.Management.Automation.Language.AssignmentStatementAst]) {
        if ($node.Left.Extent.Text -in '$edgeId', '$ruleName', '$ruleLabel', '$remoteRanges') {
            . ([scriptblock]::Create($node.Extent.Text))
        }
        if ($node.Left.Extent.Text -eq '$existing') { $start = $node.Extent.StartOffset }
    }
}
if ($null -eq $start) { throw 'Could not locate the setup entry point.' }
$body = $tree.Extent.Text.Substring($start)
if ($body -match 'TcpClient|Start-Process|\.exe\b') { throw 'Unmocked system operation in setup.' }
$run = [scriptblock]::Create('[CmdletBinding(SupportsShouldProcess)] param()' + [Environment]::NewLine + $body)

function New-Fixture {
    @{
        Rule = $null
        Edge = [pscustomobject]@{
            BusId = $BusId
            InstanceId = 'USB\VID_27C0&PID_0859\TEST123456789'
            PersistedGuid = $null
            ClientIPAddress = $null
            IsForced = $false
        }
        OtherShares = 0
        Policies = 0
        RejectCheck = 0
        Checks = 0
        Loopback = $false
        Changes = @()
        Confirm = $BusId
    }
}
function Read-Host { $pc.Confirm }
function Get-Item {
    param($LiteralPath)
    switch ($LiteralPath) {
        'HKLM:\SOFTWARE\usbipd-win\Devices' {
            @{ SubKeyCount = $pc.OtherShares + [int][bool]$pc.Edge.PersistedGuid }
        }
        'HKLM:\SOFTWARE\usbipd-win\Policy' { @{ SubKeyCount = $pc.Policies } }
        default { throw "Unexpected registry access $LiteralPath" }
    }
}
function Invoke-FakeUsbipd {
    $script:LASTEXITCODE = 0
    switch ($args -join ' ') {
        'state' { @{Devices = @($pc.Edge)} | ConvertTo-Json -Depth 4 }
        "bind --busid $BusId" {
            if (-not $pc.Loopback) { throw 'Bound before the local USB service test.' }
            $pc.Changes += 'bind'
            $pc.Edge.PersistedGuid = [guid]::NewGuid().ToString('D')
        }
        default { throw "Unexpected USB operation $args" }
    }
}
function Get-NetFirewallRule {
    param($Name, $PolicyStore)
    if ($Name -ne $ruleName -or $PolicyStore -ne 'PersistentStore') { throw 'Wrong rule lookup.' }
    if ($pc.Rule) { $pc.Rule }
}
function New-NetFirewallRule {
    param($Name, $DisplayName, $Description)
    $pc.Changes += 'create'
    $pc.Rule = [pscustomobject]@{ Name = $Name; DisplayName = $DisplayName; Description = $Description }
}
function Set-NetFirewallRule {
    param($Name, $Description)
    $pc.Changes += 'record'
    if ($Name -ne $pc.Rule.Name) { throw 'Wrong rule update.' }
    $pc.Rule.Description = $Description
}
function Remove-NetFirewallRule { throw 'Unexpected firewall removal.' }
function Assert-OdysseyFirewall {}
function Assert-OdysseyBlock {
    param($ExpectedDescription)
    if ($ExpectedDescription -cne $pc.Rule.Description) { throw 'Unexpected block identity.' }
    $pc.Checks++
    if ($pc.Checks -eq $pc.RejectCheck) { throw 'Simulated inactive rule.' }
}
function Test-OdysseyLoopback {
    if (-not $pc.Checks) { throw 'Tested loopback before verifying the firewall.' }
    $pc.Loopback = $true
}
function Invoke-TestSetup {
    param([string] $Reject = '')
    $before = $pc.Changes.Count
    try {
        & $run -Confirm:$false -WarningAction SilentlyContinue | Out-Null
    } catch {
        if (-not $Reject -or $_.Exception.Message -notmatch $Reject) { throw }
        if ($Reject -ne 'Simulated' -and $pc.Changes.Count -ne $before) { throw 'Unsafe setup mutation.' }
        return
    }
    if ($Reject) { throw "Setup unexpectedly succeeded, expected $Reject." }
}

# A failed first check must leave only a pending block. A failed final
# check must keep the exact binding. Retrying either cannot duplicate it.
foreach ($failure in 0, 1, 2) {
    $pc = New-Fixture
    $pc.RejectCheck = $failure
    if ($failure) {
        Invoke-TestSetup -Reject 'Simulated'
        $expected = if ($failure -eq 1) { 'create' } else { 'create,bind,record' }
        if (($pc.Changes -join ',') -ne $expected) { throw "Wrong state after check $failure." }
    }
    Invoke-TestSetup
    $checks = $pc.Checks
    Invoke-TestSetup
    if ($checks -lt 2 -or $pc.Checks -le $checks -or ($pc.Changes -join ',') -ne 'create,bind,record' -or
        (Read-OdysseyRuleDescription $pc.Rule.Description).Binding -ne $pc.Edge.PersistedGuid) {
        throw 'Expected a single share and verified retries.'
    }
}

$pc.Edge.ClientIPAddress = '127.0.0.1'
Invoke-TestSetup -Reject 'verify the selected share'
$pc.Edge.ClientIPAddress = $null
$pc.Edge.PersistedGuid = [guid]::NewGuid().ToString('D')
Invoke-TestSetup -Reject 'share ID changed'
$pc = New-Fixture
$pc.RejectCheck = 1
Invoke-TestSetup -Reject 'Simulated'
$pc.RejectCheck = 2
Invoke-TestSetup -Reject 'Simulated'
if (($pc.Changes -join ',') -ne 'create') { throw 'Retry bound before verification.' }
$pc.Edge.InstanceId += 'OTHER'
Invoke-TestSetup -Reject 'different Edge'
$pc.Edge.InstanceId = (Read-OdysseyRuleDescription $pc.Rule.Description).DeviceId
$pc.Edge.PersistedGuid = [guid]::NewGuid().ToString('D')
Invoke-TestSetup -Reject 'usbipd Devices'
$pc.Edge.PersistedGuid = $null
$pc.Rule.DisplayName = 'Unrelated rule'
Invoke-TestSetup -Reject 'matching Odyssey rule'
$pc = New-Fixture
$pc.OtherShares = 1
Invoke-TestSetup -Reject 'usbipd Devices'
$pc = New-Fixture
$pc.Policies = 1
Invoke-TestSetup -Reject 'usbipd Policy'
$pc = New-Fixture
$pc.Confirm = '7-5'
Invoke-TestSetup -Reject 'cancel'
Write-Output 'Edge Direct setup passed fresh, retained rule, verified retry and conflict checks.'
