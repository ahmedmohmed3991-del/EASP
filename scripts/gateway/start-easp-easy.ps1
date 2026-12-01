param([switch]$Lite, [switch]$Lan)
$ErrorActionPreference = 'Stop'
$easyRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Write-Host 'Starting Nuvora on your PC...' -ForegroundColor Cyan
foreach ($easyCommand in @('node', 'npm', 'python')) {
    if (!(Get-Command $easyCommand -ErrorAction SilentlyContinue)) { throw "$easyCommand is required. Install it, then run this file again." }
}
$easyMongo = Get-Service -Name MongoDB -ErrorAction SilentlyContinue
if ($easyMongo -and $easyMongo.Status -ne 'Running') {
    try { Start-Service -Name MongoDB } catch { throw 'MongoDB is stopped. Start the MongoDB service in Windows Services, then run EASP again.' }
}
# Restart only the processes recorded by EASP, so updates load immediately.
& (Join-Path (Split-Path -Parent $PSScriptRoot) 'agent\stop-endpoint-agent.ps1') -Port 3080
& (Join-Path $PSScriptRoot 'stop-gateway-native.ps1')
& (Join-Path $PSScriptRoot 'start-gateway-native.ps1') -Voice:(!$Lite) -Lan:$Lan
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw 'EASP could not start. Read the message above.' }
$easyRuntime = Join-Path $easyRoot '.gateway-runtime'
$easyAccounts = @('Nuvora local login details - keep this file private', 'Open http://localhost:3080', '')
$easySettings = @{}
Get-Content -LiteralPath (Join-Path $easyRoot '.env.gateway') | ForEach-Object {
    if ($_ -match '^([A-Z_]+)=(.*)$') { $easySettings[$Matches[1]] = $Matches[2] }
}
foreach ($easyRole in @('ADMIN', 'ANALYST', 'EMPLOYEE')) {
    $easyEmail = if ($easyRole -eq 'ADMIN') { 'admin@easp.local' } else { "$($easyRole.ToLowerInvariant())@easp.local" }
    $easyAccounts += "$easyEmail : $($easySettings["GATEWAY_${easyRole}_PASSWORD"])"
}
$easyAccounts += ''; $easyAccounts += 'These are the generated initial passwords. If changed, use your current password and authenticator.'
Set-Content -LiteralPath (Join-Path $easyRuntime 'login-details.txt') -Value $easyAccounts -Encoding UTF8
Start-Process 'http://localhost:3080'
Write-Host 'Nuvora is ready. Your browser is open.' -ForegroundColor Green
Write-Host 'Use EASP Login Details.cmd to see the local account passwords.'
Write-Host 'Use Stop EASP.cmd when you finish. Your saved data will remain.'
