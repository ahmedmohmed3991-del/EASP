param([switch]$Lan, [switch]$Gpu, [switch]$Voice)
$ErrorActionPreference = 'Stop'
$gatewayRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
& (Join-Path $PSScriptRoot 'setup-gateway.ps1') -ConfigureOnly -Lan:$Lan
$gatewayRuntime = Join-Path $gatewayRoot '.gateway-runtime'
New-Item -ItemType Directory -Path $gatewayRuntime -Force | Out-Null
foreach ($gatewayPackage in @('backend', 'frontend')) {
    if (!(Test-Path -LiteralPath (Join-Path $gatewayRoot "$gatewayPackage/node_modules"))) {
        Push-Location (Join-Path $gatewayRoot $gatewayPackage)
        try {
            & npm ci
            if ($LASTEXITCODE -ne 0) { throw "Dependencies could not be installed for $gatewayPackage." }
        } finally { Pop-Location }
    }
}
Get-Content -LiteralPath (Join-Path $gatewayRoot '.env.gateway') | ForEach-Object {
    if ($_ -match '^([A-Z_]+)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process') }
}
$gatewayPython = Join-Path $gatewayRoot 'ai_service/venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $gatewayPython)) {
    $gatewayPython = Join-Path $gatewayRuntime 'venv/Scripts/python.exe'
}
if (!(Test-Path -LiteralPath $gatewayPython)) {
    & python -m venv (Join-Path $gatewayRuntime 'venv')
    if ($LASTEXITCODE -ne 0) { throw 'Python is required for inspection service setup.' }
    $gatewayPython = Join-Path $gatewayRuntime 'venv/Scripts/python.exe'
    & $gatewayPython -m pip install fastapi==0.115.12 uvicorn==0.34.2
    if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
}
if ($Voice) {
    & $gatewayPython -c 'import torch, torchaudio, numpy, scipy, faster_whisper, multipart, transformers, safetensors' 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Installing the voice analysis dependencies. This is needed only on first setup.'
        & $gatewayPython -m pip install torch torchaudio numpy scipy faster-whisper python-multipart transformers==5.19.0 safetensors==0.8.0
        if ($LASTEXITCODE -ne 0) { throw 'Voice dependencies could not be installed. Try Start EASP Lite.cmd for chat and document protection.' }
    }
    $env:WHISPER_MODEL = Join-Path $gatewayRuntime 'whisper-base'
    & $gatewayPython (Join-Path $gatewayRoot 'ai_service/prepare_voice_runtime.py') $env:WHISPER_MODEL
    if ($LASTEXITCODE -ne 0) { throw 'Speech model preparation failed. Retry with an internet connection, or use Start EASP Lite.cmd.' }
    $env:EASP_ENABLE_VOICE = 'true'
} else { $env:EASP_ENABLE_VOICE = 'false' }
$null = & $gatewayPython -c 'import pypdf, defusedxml' 2>$null
if ($LASTEXITCODE -ne 0) {
    & $gatewayPython -m pip install pypdf==6.20.1 defusedxml==0.7.1
    if ($LASTEXITCODE -ne 0) { throw 'PDF inspection dependency installation failed.' }
}
$gatewayOllama = Join-Path $gatewayRuntime 'ollama/ollama.exe'
$env:ARABIC_NER_PATH = Join-Path $gatewayRuntime 'arabic-ner'
if (!(Test-Path -LiteralPath (Join-Path $env:ARABIC_NER_PATH 'model.onnx'))) {
    & $gatewayPython -c 'import torch' 2>$null
    if ($LASTEXITCODE -ne 0) {
        & $gatewayPython -m pip install torch --index-url https://download.pytorch.org/whl/cpu
        if ($LASTEXITCODE -ne 0) { throw 'CPU model preparation runtime unavailable.' }
    }
    & $gatewayPython -m pip install transformers==5.19.0 huggingface-hub==1.31.0 onnx==1.22.0
    if ($LASTEXITCODE -ne 0) { throw 'Arabic model preparation dependencies unavailable.' }
    & $gatewayPython (Join-Path $gatewayRoot 'ai_service/prepare_arabic_ner.py') --output $env:ARABIC_NER_PATH
    if ($LASTEXITCODE -ne 0) { throw 'Arabic model preparation failed.' }
}
& $gatewayPython -c 'import PIL, pypdfium2, onnxruntime, tokenizers' 2>$null
if ($LASTEXITCODE -ne 0) {
    & $gatewayPython -m pip install pillow==12.3.0 pypdfium2==4.30.0 onnxruntime==1.30.0 tokenizers==0.23.1
    if ($LASTEXITCODE -ne 0) { throw 'OCR / Arabic runtime dependencies unavailable.' }
}
& wsl.exe -d Ubuntu -- tesseract --list-langs 1> (Join-Path $gatewayRuntime 'ocr-languages.log') 2>$null
if ($LASTEXITCODE -ne 0 -or !(Select-String -LiteralPath (Join-Path $gatewayRuntime 'ocr-languages.log') -Pattern '^ara$' -Quiet)) {
    & wsl.exe -d Ubuntu -u root -- sh -c 'apt-get update && apt-get install -y tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng'
    if ($LASTEXITCODE -ne 0) { throw 'OCR needs Ubuntu in WSL and Tesseract Arabic/English language packages.' }
}
if (!(Test-Path -LiteralPath $gatewayOllama)) {
    $gatewayRelease = Invoke-RestMethod 'https://api.github.com/repos/ollama/ollama/releases/latest'
    $gatewayAsset = $gatewayRelease.assets | Where-Object { $_.name -eq 'ollama-windows-amd64.zip' } | Select-Object -First 1
    if (!$gatewayAsset) { throw 'Official Ollama Windows release unavailable.' }
    $gatewayArchive = Join-Path $gatewayRuntime 'ollama.zip'
    Write-Host 'Downloading the official Ollama Windows runtime. The first setup needs several GB of disk space.'
    if (!(Test-Path -LiteralPath $gatewayArchive) -or (Get-Item -LiteralPath $gatewayArchive).Length -ne $gatewayAsset.size) {
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest $gatewayAsset.browser_download_url -OutFile $gatewayArchive
    }
    if ($gatewayAsset.digest -notmatch '^sha256:([a-f0-9]{64})$') { throw 'Official release checksum unavailable.' }
    if ((Get-FileHash -LiteralPath $gatewayArchive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Matches[1]) { throw 'Ollama archive checksum mismatch.' }
    Expand-Archive -LiteralPath $gatewayArchive -DestinationPath (Join-Path $gatewayRuntime 'ollama') -Force
}
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_MODELS = Join-Path $gatewayRuntime 'models'
$env:OLLAMA_CONTEXT_LENGTH = '4096'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_FLASH_ATTENTION = '1'
$env:OLLAMA_KV_CACHE_TYPE = 'q8_0'
if (!$Gpu) {
    $env:CUDA_VISIBLE_DEVICES = '-1'
    $env:ROCR_VISIBLE_DEVICES = '-1'
    $env:OLLAMA_VULKAN = '0'
}
$env:MONGO_URI = 'mongodb://127.0.0.1:27017/easp_gateway_native'
$env:PORT = '5080'
$env:API_HOST = '127.0.0.1'
$env:NODE_ENV = 'development'
$env:EASP_GATEWAY_ONLY = 'true'
$env:AI_SERVICE_URL = 'http://127.0.0.1:8080'
$env:LLM_BASE_URL = 'http://127.0.0.1:11434/v1'
$env:EASP_BACKEND_PROXY = 'http://127.0.0.1:5080'
$env:VITE_BACKEND_URL = ''
function Start-GatewayProcess {
    param([string]$File, [string[]]$Arguments, [string]$Directory, [string]$Name)
    $gatewayProcess = Start-Process -FilePath $File -ArgumentList $Arguments -WorkingDirectory $Directory -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $gatewayRuntime "$Name.out.log") -RedirectStandardError (Join-Path $gatewayRuntime "$Name.err.log")
    @{ Id = $gatewayProcess.Id; StartedAtUtc = $gatewayProcess.StartTime.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress | Add-Content -LiteralPath (Join-Path $gatewayRuntime 'processes.jsonl')
}
function Test-GatewayPort { param([int]$Port) return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) }
if (!(Test-GatewayPort 27017)) { throw 'Start the installed MongoDB service before running this script.' }
if (!(Test-GatewayPort 11434)) { Start-GatewayProcess $gatewayOllama @('serve') $gatewayRoot 'ollama' }
if (!(Test-GatewayPort 8080)) { Start-GatewayProcess $gatewayPython @('-m', 'uvicorn', 'gateway_app:app', '--host', '127.0.0.1', '--port', '8080') (Join-Path $gatewayRoot 'ai_service') 'inspection' }
$gatewayNode = (Get-Command node).Source
if (!(Test-GatewayPort 5080)) { Start-GatewayProcess $gatewayNode @('src/server.js') (Join-Path $gatewayRoot 'backend') 'backend' }
if (!(Test-GatewayPort 3080)) {
    $gatewayBind = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
    Start-GatewayProcess $gatewayNode @('node_modules/vite/bin/vite.js', '--host', $gatewayBind, '--port', '3080', '--strictPort') (Join-Path $gatewayRoot 'frontend') 'frontend'
}
$gatewayReady = $false
for ($gatewayAttempt = 0; $gatewayAttempt -lt 30; $gatewayAttempt++) {
    try { Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null; $gatewayReady = $true; break }
    catch { Start-Sleep -Seconds 1 }
}
if (!$gatewayReady) { throw 'Ollama could not start. Check .gateway-runtime/ollama.err.log.' }
Write-Host 'Preparing the local AI model. Initial download progress is stored under .gateway-runtime.'
$gatewayInstalledModels = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
if (!($gatewayInstalledModels.models | Where-Object { $_.name -eq $env:LLM_MODEL })) {
    & $gatewayOllama pull $env:LLM_MODEL 1> (Join-Path $gatewayRuntime 'model-download.out.log') 2> (Join-Path $gatewayRuntime 'model-download.err.log')
    if ($LASTEXITCODE -ne 0) { throw 'AI model download failed; run this script again to resume.' }
}
$gatewayHealthy = $false
for ($gatewayAttempt = 0; $gatewayAttempt -lt 180; $gatewayAttempt++) {
    try {
        $gatewayHealth = Invoke-RestMethod 'http://127.0.0.1:3080/health' -TimeoutSec 2
        $gatewayInspection = Invoke-RestMethod 'http://127.0.0.1:8080/health' -TimeoutSec 2
        $gatewayExpectedProfile = if ($Voice) { 'gateway-with-voice' } else { 'gateway-only' }
        if ($gatewayHealth.dependencies.mongodb.connected -and $gatewayInspection.profile -eq $gatewayExpectedProfile) { $gatewayHealthy = $true; break }
    } catch { }
    Start-Sleep -Seconds 1
}
if (!$gatewayHealthy) { throw 'Gateway startup incomplete. Check the service logs under .gateway-runtime.' }
if ($Voice -and $gatewayInspection.voice -ne 'ready') { Write-Warning 'Chat and document protection are ready, but a voice model is unavailable. Check System health and the inspection log.' }
if (Test-Path -LiteralPath (Join-Path $gatewayRoot '.gateway-runtime/endpoint-agent/config-3080.json')) { & (Join-Path (Split-Path -Parent $PSScriptRoot) 'agent\start-endpoint-agent.ps1') -Port 3080 }
Write-Host 'Gateway: http://localhost:3080. Open Secure AI chat as employee and Live activity as analyst/admin.'
Write-Host 'Each account password is stored in .env.gateway under GATEWAY_ADMIN_PASSWORD, GATEWAY_ANALYST_PASSWORD or GATEWAY_EMPLOYEE_PASSWORD.'
if ($Lan) {
    Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object { Write-Host "Team URL: http://$($_.IPv4Address.IPAddress):3080" }
}
