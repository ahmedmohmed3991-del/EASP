param([Parameter(Mandatory)][string]$Gateway, [Parameter(Mandatory)][string]$DeviceId, [Parameter(Mandatory)][string]$Folder)
$ErrorActionPreference = 'Stop'
$agentUri = [Uri]$Gateway
if ($agentUri.UserInfo -or $agentUri.Query -or $agentUri.Fragment -or $agentUri.AbsolutePath -ne '/' -or ($agentUri.Scheme -ne 'https' -and !($agentUri.Scheme -eq 'http' -and $agentUri.Host -in @('localhost','127.0.0.1')))) { throw 'Use a gateway origin. Remote devices require HTTPS.' }
if ($DeviceId -notmatch '^[a-f0-9]{24}$') { throw 'Enter the device ID from Devices and files.' }
$agentDirectory = Get-Item -LiteralPath $Folder
if (!$agentDirectory.PSIsContainer -or ($agentDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Choose an existing normal folder, not a link.' }
$agentEnrollmentSecure = Read-Host 'One-time enrollment token from EASP' -AsSecureString
$agentEnrollment = [Net.NetworkCredential]::new('', $agentEnrollmentSecure).Password
if ($agentEnrollment -notmatch '^[a-f0-9]{64}$') { throw 'Invalid enrollment token' }
$agentClaim = Invoke-RestMethod "$($Gateway.TrimEnd('/'))/api/v1/endpoints/claim" -MaximumRedirection 0 -Method Post -ContentType 'application/json' -Body (@{deviceId=$DeviceId;enrollmentToken=$agentEnrollment} | ConvertTo-Json)
$agentEnrollment=$null; $agentEnrollmentSecure=$null
Add-Type -AssemblyName System.Security.Cryptography.ProtectedData
$agentProtected = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($agentClaim.data.credential), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
$agentRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'EASP/agent'
New-Item -ItemType Directory -Path $agentRoot -Force | Out-Null
$agentConfigPath = Join-Path $agentRoot "config-$DeviceId.json"
@{origin=$Gateway.TrimEnd('/');deviceId=$DeviceId;tokenProtected=[Convert]::ToBase64String($agentProtected);folder=$agentDirectory.FullName;stateFile=(Join-Path $agentRoot "state-$DeviceId.json")} | ConvertTo-Json | Set-Content -LiteralPath $agentConfigPath -Encoding utf8
$agentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $agentRoot /inheritance:r /grant:r "${agentIdentity}:(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict agent configuration permissions.' }
$agentClaim=$null
Write-Host 'Enrollment complete. From the folder containing endpoint-agent, run with Python 3.10 or later:'
Write-Host ('python ".\endpoint-agent\agent.py" --config "' + $agentConfigPath + '"')
