param([switch]$Lan, [switch]$ConfigureOnly, [switch]$NativeModel, [ValidateRange(1024,65535)][int]$Port = 3080)
$ErrorActionPreference = 'Stop'
$gatewayRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$gatewayEnv = Join-Path $gatewayRoot '.env.gateway'
function New-GatewaySecret {
    param([int]$Bytes = 32)
    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($buffer)).Replace('-', '').ToLowerInvariant()
}
if (!(Test-Path -LiteralPath $gatewayEnv)) {
    $gatewaySettings = @(
        "GATEWAY_MONGO_PASSWORD=$(New-GatewaySecret)",
        "GATEWAY_ADMIN_PASSWORD=$(New-GatewaySecret -Bytes 12)",
        "GATEWAY_ANALYST_PASSWORD=$(New-GatewaySecret -Bytes 12)",
        "GATEWAY_EMPLOYEE_PASSWORD=$(New-GatewaySecret -Bytes 12)",
        "JWT_SECRET=$(New-GatewaySecret)",
        "JWT_REFRESH_SECRET=$(New-GatewaySecret)",
        "ENCRYPTION_SECRET_KEY=$(New-GatewaySecret)",
        "AI_SERVICE_TOKEN=$(New-GatewaySecret)",
        'LLM_MODEL=qwen3.5:0.8b',
        'GATEWAY_BIND_ADDRESS=127.0.0.1',
        'ALLOWED_ORIGINS=http://localhost:3080,http://127.0.0.1:3080'
    )
    Set-Content -LiteralPath $gatewayEnv -Value $gatewaySettings -Encoding ascii
}
# Add missing role credentials without changing any already configured secret.
$gatewaySettings = @(Get-Content -LiteralPath $gatewayEnv)
foreach ($gatewayCredential in @('GATEWAY_ADMIN_PASSWORD', 'GATEWAY_ANALYST_PASSWORD', 'GATEWAY_EMPLOYEE_PASSWORD')) {
    if (!($gatewaySettings | Where-Object { $_ -like "$gatewayCredential=*" })) {
        $gatewaySettings += "$gatewayCredential=$(New-GatewaySecret -Bytes 12)"
    }
}
Set-Content -LiteralPath $gatewayEnv -Value $gatewaySettings -Encoding ascii
if ($Lan) {
    $gatewayAddresses = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.AddressState -eq 'Preferred' } | Select-Object -ExpandProperty IPAddress)
    $gatewaySettings = Get-Content -LiteralPath $gatewayEnv
    $gatewaySettings = $gatewaySettings | Where-Object { $_ -notmatch '^(GATEWAY_BIND_ADDRESS|ALLOWED_ORIGINS)=' }
    $gatewayOrigins = @('http://localhost:3080', 'http://127.0.0.1:3080', 'http://localhost:3081', 'http://127.0.0.1:3081', "http://localhost:$Port", "http://127.0.0.1:$Port") + @($gatewayAddresses | ForEach-Object { "http://${_}:3080"; "http://${_}:3081"; "http://${_}:$Port" })
    $gatewaySettings += 'GATEWAY_BIND_ADDRESS=0.0.0.0'
    $gatewaySettings += "ALLOWED_ORIGINS=$(($gatewayOrigins | Select-Object -Unique) -join ',')"
    Set-Content -LiteralPath $gatewayEnv -Value $gatewaySettings -Encoding ascii
}
if (!$Lan -and $Port -ne 3080) {
    $gatewaySettings = @(Get-Content -LiteralPath $gatewayEnv)
    $gatewayExistingOrigins = (($gatewaySettings | Where-Object { $_ -match '^ALLOWED_ORIGINS=' }) -replace '^ALLOWED_ORIGINS=', '') -split ','
    $gatewaySettings = @($gatewaySettings | Where-Object { $_ -notmatch '^ALLOWED_ORIGINS=' })
    $gatewaySettings += "ALLOWED_ORIGINS=$((@($gatewayExistingOrigins) + @("http://localhost:$Port", "http://127.0.0.1:$Port") | Select-Object -Unique) -join ',')"
    Set-Content -LiteralPath $gatewayEnv -Value $gatewaySettings -Encoding ascii
}
if ($ConfigureOnly) { return }
Push-Location $gatewayRoot
try {
    & docker info --format '{{.ServerVersion}}' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop, then run setup-gateway.ps1 again.' }
    $env:GATEWAY_PORT = "$Port"
    $gatewayComposeArgs = @('--env-file', '.env.gateway', '-f', 'compose.gateway.yml')
    if ($NativeModel) {
        $gatewayTags = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 10
        if (!$gatewayTags.models) { throw 'Start start-gateway-native.ps1 first to provide the local AI model.' }
        $gatewayComposeArgs += @('-f', 'compose.gateway-native-model.yml')
    }
    & docker compose @gatewayComposeArgs up -d --build
    if ($LASTEXITCODE -ne 0) { throw 'Gateway containers could not start.' }
    if ($Port -eq 3081 -and (Test-Path -LiteralPath (Join-Path $gatewayRoot '.gateway-runtime/endpoint-agent/config-3081.json'))) { & (Join-Path (Split-Path -Parent $PSScriptRoot) 'agent\start-endpoint-agent.ps1') -Port 3081 }
    $gatewayModel = (Get-Content -LiteralPath $gatewayEnv | Where-Object { $_ -match '^LLM_MODEL=' }) -replace '^LLM_MODEL=', ''
    if (!$NativeModel) {
        & docker compose @gatewayComposeArgs exec -T ollama ollama pull $gatewayModel
        if ($LASTEXITCODE -ne 0) { throw 'The AI model download failed. Run the setup again to resume.' }
    }
    Write-Host "Open http://localhost:$Port. Accounts: admin@easp.local, analyst@easp.local, employee@easp.local."
    Write-Host 'Each account has its own generated password in .env.gateway under GATEWAY_ADMIN_PASSWORD, GATEWAY_ANALYST_PASSWORD or GATEWAY_EMPLOYEE_PASSWORD.'
    if ($Lan) { $gatewayAddresses | ForEach-Object { Write-Host "Team URL: http://${_}:$Port" } }
} finally { Pop-Location }
