# Validate the exact helper being shipped without changing the firewall or USB.
#Requires -Version 5.1
param([string] $Helper = "$PSScriptRoot/Edge-Direct.ps1")
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$tokens = $null
$errors = $null
$tree = [System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path -LiteralPath $Helper).Path, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw ($errors | Out-String) }
# Load only the pure codec and device identifier pattern, never setup code.
foreach ($node in $tree.EndBlock.Statements) {
    if (($node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
            $node.Name -in 'Get-OdysseyRuleDescription', 'Read-OdysseyRuleDescription') -or
        ($node -is [System.Management.Automation.Language.AssignmentStatementAst] -and
            $node.Left.Extent.Text -eq '$edgeId')) {
        . ([scriptblock]::Create($node.Extent.Text))
    }
}
$device = 'USB\VID_27C0&PID_0859\TEST123456789'
foreach ($binding in 'pending', ([guid]::NewGuid().ToString('D'))) {
    $description = Get-OdysseyRuleDescription -DeviceId $device -Binding $binding
    if ($description.Contains('|') -or $description.Length -lt 1 -or $description.Length -ge 10000) {
        throw 'Description violates the Windows FW_RULE specification.'
    }
    foreach ($text in $description, "Odyssey Edge Direct v1|$device|$binding") {
        $record = Read-OdysseyRuleDescription -Text $text
        if ($record.DeviceId -cne $device -or $record.Binding -cne $binding) {
            throw 'Undo did not recover the original controller and binding.'
        }
    }
}
foreach ($bad in 'Unrelated rule', 'Odyssey Edge Direct v2 / another-device / pending',
    "Odyssey Edge Direct v2 / $device / invalid", "$description / extra", "Odyssey Edge Direct v1|$device|") {
    $rejected = $false
    try { Read-OdysseyRuleDescription -Text $bad | Out-Null } catch { $rejected = $true }
    if (-not $rejected) { throw 'Unexpected rule accepted for removal.' }
}
Write-Output 'Edge Direct descriptions passed pending, bound, legacy and invalid-rule checks.'
