param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$item = Get-Item -LiteralPath $Directory
if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Private directory required' }
if (@(Get-ChildItem -LiteralPath $item.FullName -Force).Count -ne 0) { throw 'Empty owned budget directory required' }
$currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$sidType = [Security.Principal.SecurityIdentifier]
if ($item.GetAccessControl().GetOwner($sidType) -ne $currentSid) { throw 'Budget directory must already be owned by the current user' }
# Restrict the DACL alone. Setting the owner of an already owned directory can
# require a separate privilege under Windows even when changing the DACL works.
$acl = $item.GetAccessControl([Security.AccessControl.AccessControlSections]::Access)
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in $acl.GetAccessRules($true, $false, $sidType)) { $acl.RemoveAccessRuleSpecific($rule) }
foreach ($sid in @($currentSid, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
$item.SetAccessControl($acl)
$actual = $item.GetAccessControl()
if ($actual.GetOwner($sidType) -ne $currentSid) { throw 'Budget directory owner changed' }
if (-not $actual.AreAccessRulesProtected) { throw 'Budget directory ACL inheritance remained enabled' }
$allowed = @($currentSid.Value, 'S-1-5-18', 'S-1-5-32-544')
foreach ($rule in $actual.GetAccessRules($true, $true, $sidType)) {
    if ($rule.IdentityReference.Value -notin $allowed -or $rule.AccessControlType -ne 'Allow' -or $rule.IsInherited) { throw 'Unexpected budget directory access' }
}
