param([string]$Domain = 'easp.example.invalid', [string]$AdminEmail = 'admin@example.invalid')
$ErrorActionPreference = 'Stop'
$productionRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if ($Domain -notmatch '^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$') { throw 'Enter a domain name without https:// or a path.' }
if ($AdminEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw 'Enter a valid administrator email.' }
$productionEnvPath = Join-Path $productionRoot '.env.production'
function New-ProductionSecret {
    $productionBytes = New-Object byte[] 32
    $productionRandom = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $productionRandom.GetBytes($productionBytes) } finally { $productionRandom.Dispose() }
    return ([BitConverter]::ToString($productionBytes)).Replace('-', '').ToLowerInvariant()
}
if (!(Test-Path -LiteralPath $productionEnvPath)) {
    $productionLines = @("EASP_DOMAIN=$Domain", "INITIAL_ADMIN_EMAIL=$AdminEmail", 'LLM_MODEL=qwen3.5:0.8b')
    foreach ($productionKey in @('PRODUCTION_MONGO_PASSWORD','JWT_SECRET','JWT_REFRESH_SECRET','ENCRYPTION_SECRET_KEY','AI_SERVICE_TOKEN','INITIAL_ADMIN_PASSWORD','BACKUP_KEY')) {
        $productionLines += "$productionKey=$(New-ProductionSecret)"
    }
    [IO.File]::WriteAllLines($productionEnvPath, $productionLines)
    Write-Host 'Created private .env.production. Keep it outside Git and protect it like a password vault.'
} else { Write-Host 'Existing production secrets preserved.' }
$productionContents = [IO.File]::ReadAllText($productionEnvPath)
if ($productionContents -notmatch '(?m)^PRODUCTION_MONGO_APP_PASSWORD=') {
    [IO.File]::AppendAllText($productionEnvPath, "`nPRODUCTION_MONGO_APP_PASSWORD=$(New-ProductionSecret)`n")
}
if ($productionContents -notmatch '(?m)^OLLAMA_IMAGE=') {
    [IO.File]::AppendAllText($productionEnvPath, "`nOLLAMA_IMAGE=ollama/ollama@sha256:adca95a12c2b386a8f9a995e7fa0600e187e3323b5e5522f5a6c3b1ec73eff99`n")
}
& docker compose --env-file $productionEnvPath -f (Join-Path $productionRoot 'compose.production.yml') config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Deployment configuration validation failed.' }
Write-Host 'Deployment configuration validated. Nothing was published or started.'
