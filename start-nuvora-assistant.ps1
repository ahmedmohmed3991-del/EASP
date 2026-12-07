param([ValidateSet('qwen3.5:0.8b','qwen3.5:4b')][string]$Model)
$ErrorActionPreference = 'Stop'
$nuvoraRoot = $PSScriptRoot
$nuvoraRuntime = Join-Path $nuvoraRoot '.team-runtime'
$nuvoraOllamaRuntime = Join-Path $nuvoraRoot '.gateway-runtime'
if (!$Model) {
    $Model = (Get-Content -LiteralPath (Join-Path $nuvoraRoot 'team/assistant-model.json') -Raw | ConvertFrom-Json).model
}
if (!(Test-Path -LiteralPath (Join-Path $nuvoraRuntime 'venv/Scripts/python.exe'))) {
    throw 'Run node team/dev.cjs setup once to enable local development.'
}
$nuvoraOllamaUrl = 'http://127.0.0.1:11434'
function Get-NuvoraModels {
    try { return (Invoke-RestMethod "$nuvoraOllamaUrl/api/tags" -TimeoutSec 2).models } catch { return $null }
}
$nuvoraModels = Get-NuvoraModels
if (!$nuvoraModels) {
    if (Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Ollama is listening on port 11434 but did not report installed models.'
    }
    $nuvoraOllamaBinary = Join-Path $nuvoraOllamaRuntime 'ollama/ollama.exe'
    if (!(Test-Path -LiteralPath $nuvoraOllamaBinary)) {
        $nuvoraInstalledOllama = Get-Command ollama -ErrorAction SilentlyContinue
        if (!$nuvoraInstalledOllama) { throw 'Start the installed Ollama service first.' }
        $nuvoraOllamaBinary = $nuvoraInstalledOllama.Source
    }
    $env:OLLAMA_HOST = '127.0.0.1:11434'
    if (Test-Path -LiteralPath (Join-Path $nuvoraOllamaRuntime 'models')) {
        $env:OLLAMA_MODELS = Join-Path $nuvoraOllamaRuntime 'models'
    }
    $env:OLLAMA_CONTEXT_LENGTH = '2048'
    $env:OLLAMA_NUM_PARALLEL = '1'
    $env:OLLAMA_MAX_LOADED_MODELS = '1'
    $env:OLLAMA_NO_CLOUD = '1'
    $nuvoraStart = @{
        FilePath = $nuvoraOllamaBinary
        ArgumentList = 'serve'
        WindowStyle = 'Hidden'
        RedirectStandardOutput = Join-Path $nuvoraRuntime 'assistant-ollama.out.log'
        RedirectStandardError = Join-Path $nuvoraRuntime 'assistant-ollama.err.log'
    }
    Start-Process @nuvoraStart
    for ($nuvoraTry = 0; $nuvoraTry -lt 25; $nuvoraTry++) {
        $nuvoraModels = Get-NuvoraModels
        if ($nuvoraModels) { break }
        Start-Sleep -Milliseconds 500
    }
}
if (!($nuvoraModels | Where-Object name -eq $Model)) { throw "The chosen model $Model is not installed. No download was started." }
$env:NUVORA_LOCAL_OLLAMA = 'true'
$env:NUVORA_ASSISTANT_PRELOAD = 'true'
$env:LLM_MODEL = $Model

Push-Location -LiteralPath $nuvoraRoot
try {
    & node team/dev.cjs start
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally { Pop-Location }

