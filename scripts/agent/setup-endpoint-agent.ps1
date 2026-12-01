param([ValidateSet(3080,3081)][int]$Port = 3080)
$ErrorActionPreference = 'Stop'
$agentRepoRoot = Split-Path -Parent (Split-Path -Parent $agentRepoRoot)
$agentRoot = Join-Path $agentRepoRoot '.gateway-runtime/endpoint-agent'
New-Item -ItemType Directory -Path $agentRoot -Force | Out-Null
$agentConfigPath = Join-Path $agentRoot "config-$Port.json"
if (Test-Path -LiteralPath $agentConfigPath) { Write-Host 'Existing agent configuration preserved.'; return }
$agentOrigin = "http://localhost:$Port"
$agentSettings = @{}
Get-Content -LiteralPath (Join-Path $agentRepoRoot '.env.gateway') | ForEach-Object { if ($_ -match '^([A-Z_]+)=(.*)$') { $agentSettings[$Matches[1]] = $Matches[2] } }
$agentLogin = Invoke-RestMethod "$agentOrigin/api/v1/auth/login" -Method Post -ContentType 'application/json' -Body (@{email='admin@easp.local';password=$agentSettings.GATEWAY_ADMIN_PASSWORD} | ConvertTo-Json)
$agentHeaders = @{ Authorization = "Bearer $($agentLogin.token)" }
$agentEnroll = Invoke-RestMethod "$agentOrigin/api/v1/endpoints/devices" -Method Post -Headers $agentHeaders -ContentType 'application/json' -Body (@{name="Windows demo agent ($Port)"} | ConvertTo-Json)
$agentClaim = Invoke-RestMethod "$agentOrigin/api/v1/endpoints/claim" -Method Post -ContentType 'application/json' -Body (@{deviceId=$agentEnroll.data.device._id;enrollmentToken=$agentEnroll.data.enrollmentToken} | ConvertTo-Json)
Add-Type -AssemblyName System.Security.Cryptography.ProtectedData
$agentProtected = [System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($agentClaim.data.credential), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
$agentFolder = Join-Path $agentRepoRoot ".gateway-runtime/monitored-demo-$Port"
New-Item -ItemType Directory -Path $agentFolder -Force | Out-Null
@{origin=$agentOrigin;deviceId=$agentClaim.data.device._id;tokenProtected=[Convert]::ToBase64String($agentProtected);folder=$agentFolder;stateFile=(Join-Path $agentRoot "state-$Port.json")} | ConvertTo-Json | Set-Content -LiteralPath $agentConfigPath -Encoding utf8
$agentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $agentRoot /inheritance:r /grant:r "${agentIdentity}:(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict agent configuration permissions.' }
$agentSettings.Clear(); $agentLogin=$null; $agentClaim=$null; $agentEnroll=$null
Write-Host "Agent enrolled. Demo folder: $agentFolder"
