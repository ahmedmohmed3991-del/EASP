param([ValidateSet(3080,3081)][int]$Port = 3080)
$ErrorActionPreference = 'Stop'
$agentRepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$agentRoot = Join-Path $agentRepoRoot '.gateway-runtime/endpoint-agent'
$agentConfig = Join-Path $agentRoot "config-$Port.json"
if (!(Test-Path -LiteralPath $agentConfig)) { & (Join-Path $PSScriptRoot 'setup-endpoint-agent.ps1') -Port $Port }
$agentPidPath = Join-Path $agentRoot "process-$Port.json"
if (Test-Path -LiteralPath $agentPidPath) {
    $agentEntry = Get-Content -LiteralPath $agentPidPath | ConvertFrom-Json
    $agentCurrent = Get-Process -Id $agentEntry.Id -ErrorAction SilentlyContinue
    if ($agentCurrent -and $agentCurrent.StartTime.ToUniversalTime().ToString('o') -eq ([datetime]$agentEntry.StartedAtUtc).ToUniversalTime().ToString('o')) { Write-Host 'Agent already running.'; return }
}
$agentPython = Join-Path $agentRepoRoot 'ai_service/venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $agentPython)) { $agentPython = Join-Path $agentRepoRoot '.gateway-runtime/venv/Scripts/python.exe' }
$agentScript = Join-Path $agentRepoRoot 'endpoint-agent/agent.py'
$agentProcess = Start-Process -FilePath $agentPython -ArgumentList @(('"' + $agentScript + '"'), '--config', ('"' + $agentConfig + '"')) -WorkingDirectory $agentRepoRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $agentRoot "agent-$Port.out.log") -RedirectStandardError (Join-Path $agentRoot "agent-$Port.err.log")
$agentRecord = @{Id=$agentProcess.Id;StartedAtUtc=$agentProcess.StartTime.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress
Set-Content -LiteralPath $agentPidPath -Value $agentRecord
Add-Content -LiteralPath (Join-Path $agentRepoRoot '.gateway-runtime/processes.jsonl') -Value $agentRecord
Write-Host "Agent started for port $Port. Only the configured demo folder is monitored."
