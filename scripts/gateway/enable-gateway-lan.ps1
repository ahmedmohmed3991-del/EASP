# Run as Administrator once. Only trusted local-subnet clients can reach the demo.
$ErrorActionPreference = 'Stop'
$gatewayRoot = Split-Path -Parent (Split-Path -Parent $gatewayRoot)
$gatewayIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$gatewayPrincipal = [Security.Principal.WindowsPrincipal]::new($gatewayIdentity)
if (!$gatewayPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Administrator access is required to configure the Windows firewall.'
}
$gatewayRuleName = 'EASP-Gateway-LAN'
$gatewayRule = Get-NetFirewallRule -Name $gatewayRuleName -ErrorAction SilentlyContinue
if ($gatewayRule) {
    $gatewayRule | Set-NetFirewallRule -Enabled True -Direction Inbound -Action Allow -Profile Any
    $gatewayRule | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -Protocol TCP -LocalPort 3080,3081
    $gatewayRule | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -RemoteAddress LocalSubnet
} else {
    New-NetFirewallRule -Name $gatewayRuleName -DisplayName 'EASP Gateway LAN' -Enabled True -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3080,3081 -RemoteAddress LocalSubnet -Profile Any | Out-Null
}
New-Item -ItemType Directory -Path (Join-Path $gatewayRoot '.gateway-runtime') -Force | Out-Null
'Local-subnet TCP access enabled for ports 3080 and 3081.' | Set-Content -LiteralPath (Join-Path $gatewayRoot '.gateway-runtime/lan-ready.txt')
