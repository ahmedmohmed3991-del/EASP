# EASP Enterprise AI Security Platform - PowerShell Launcher
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  EASP - Enterprise AI Security Platform Launcher" -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Cyan

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ollamaExe = Join-Path $root ".gateway-runtime\ollama\ollama.exe"
$ollamaModels = Join-Path $root ".gateway-runtime\models"

Write-Host "`n[1/4] Starting Local Ollama LLM (Model: qwen3.5:0.8b, Port 11434)..." -ForegroundColor Yellow
$ollamaUp = [bool](Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue)
if (-not $ollamaUp -and (Test-Path -LiteralPath $ollamaExe)) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:OLLAMA_HOST='127.0.0.1:11434'; `$env:OLLAMA_MODELS='$ollamaModels'; `$env:OLLAMA_CONTEXT_LENGTH='2048'; `$env:OLLAMA_NUM_PARALLEL='1'; `$env:OLLAMA_FLASH_ATTENTION='1'; `$env:OLLAMA_KV_CACHE_TYPE='q8_0'; `$env:CUDA_VISIBLE_DEVICES='-1'; `$env:ROCR_VISIBLE_DEVICES='-1'; `$env:OLLAMA_VULKAN='0'; Write-Host '--- Nuvora Local Ollama LLM (Port 11434, Model: qwen3.5:0.8b) ---' -ForegroundColor Green; & '$ollamaExe' serve"
    for ($i = 0; $i -lt 25; $i++) {
        try {
            Invoke-RestMethod "http://127.0.0.1:11434/v1/models" -TimeoutSec 2 | Out-Null
            break
        } catch {
            Start-Sleep -Seconds 1
        }
    }
} elseif ($ollamaUp) {
    Write-Host "      Ollama already running on port 11434." -ForegroundColor Gray
} else {
    Write-Warning "Local Ollama binary not found at $ollamaExe; Nuvora AI Chatbot will stay offline."
}

Write-Host "[2/4] Starting Python FastAPI AI Microservice (Port 8000)..." -ForegroundColor Yellow
$pythonExe = "C:\Users\kimoa\miniconda3\python.exe"
if (-not (Test-Path $pythonExe)) { $pythonExe = "python" }
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\ai_service'; Write-Host '--- EASP AI Microservice (Port 8000) ---' -ForegroundColor Green; & '$pythonExe' app.py"

Write-Host "      Waiting for AI models & voice detectors to initialize..." -ForegroundColor Gray
for ($i = 0; $i -lt 30; $i++) {
    try {
        Invoke-RestMethod "http://127.0.0.1:8000/health" -TimeoutSec 2 | Out-Null
        break
    } catch {
        Start-Sleep -Seconds 1
    }
}

Write-Host "[3/4] Starting Node.js Express Backend (Port 5000 -> Ollama qwen3.5:0.8b)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend'; `$env:LLM_BASE_URL='http://127.0.0.1:11434/v1'; `$env:LLM_MODEL='qwen3.5:0.8b'; Write-Host '--- EASP Backend (Port 5000) ---' -ForegroundColor Green; npm start"

Start-Sleep -Seconds 3

Write-Host "[4/4] Starting React Vite Frontend (Port 3000)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\frontend'; Write-Host '--- EASP Frontend (Port 3000) ---' -ForegroundColor Green; npm run dev"

Write-Host "`nAll services (Ollama qwen3.5:0.8b + AI Service + Backend + Frontend) are running!" -ForegroundColor Green
Write-Host "Opening your browser at: http://localhost:3000..." -ForegroundColor Cyan

Start-Sleep -Seconds 2
Start-Process "http://localhost:3000"

Write-Host "`nLogins (http://localhost:3000):" -ForegroundColor Yellow
Write-Host "  Administrator: admin@easp.local    / Password123!"
Write-Host "  Employee:      employee@easp.local / Password123!`n"
