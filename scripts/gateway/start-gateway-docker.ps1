param([switch]$Lan, [ValidateRange(1024,65535)][int]$Port = 3081)
$ErrorActionPreference = 'Stop'
& docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Starting Docker Desktop...'
    & docker desktop start --timeout 60
    if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop could not start. Check its error message before retrying.' }
}
& (Join-Path $PSScriptRoot 'start-gateway-native.ps1') -Lan:$Lan
& (Join-Path $PSScriptRoot 'setup-gateway.ps1') -NativeModel -Port $Port -Lan:$Lan
