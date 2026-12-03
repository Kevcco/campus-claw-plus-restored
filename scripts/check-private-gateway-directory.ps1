param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference='Stop'
try {
    $item=Get-Item -LiteralPath $Directory
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'invalid' }
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $acl=$item.GetAccessControl()
    if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid) { throw 'invalid' }
    $allowed=@($sid,'S-1-5-18','S-1-5-32-544')
    foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
        if ($rule.IdentityReference.Value -notin $allowed -or $rule.AccessControlType -ne 'Allow' -or $rule.IsInherited) { throw 'invalid' }
    }
} catch { [Console]::Error.WriteLine('Private gateway directory unavailable'); exit 1 }
