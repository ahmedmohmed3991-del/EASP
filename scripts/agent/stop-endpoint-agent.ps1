param([ValidateSet(3080,3081)][int]$Port = 3080)
$ErrorActionPreference = 'Stop'
$agentRepoRoot = Split-Path -Parent (Split-Path -Parent $agentRepoRoot)
$agentPidPath = Join-Path $agentRepoRoot ".gateway-runtime/endpoint-agent/process-$Port.json"
$agentManifest = Join-Path $agentRepoRoot '.gateway-runtime/processes.jsonl'
$agentScriptPath = Join-Path $agentRepoRoot 'endpoint-agent/agent.py'
$agentConfigPath = Join-Path $agentRepoRoot ".gateway-runtime/endpoint-agent/config-$Port.json"
$agentSnapshot = @(Get-CimInstance Win32_Process)
function Stop-AgentTree {
    param([int]$ProcessId, [datetime]$StartedAt)
    foreach ($child in $agentSnapshot | Where-Object { $_.ParentProcessId -eq $ProcessId -and $_.CreationDate -ge $StartedAt }) {
        $currentChild = Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
        if ($currentChild -and [Math]::Abs(($currentChild.StartTime - $child.CreationDate).TotalSeconds) -lt 1) { Stop-AgentTree -ProcessId $child.ProcessId -StartedAt $currentChild.StartTime }
    }
    $current = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($current -and $current.StartTime.ToUniversalTime().ToString('o') -eq $StartedAt.ToUniversalTime().ToString('o')) { Stop-Process -Id $ProcessId -ErrorAction SilentlyContinue }
}
$agentRecords = @()
if (Test-Path -LiteralPath $agentManifest) { $agentRecords += Get-Content -LiteralPath $agentManifest | ForEach-Object { $_ | ConvertFrom-Json } }
if (Test-Path -LiteralPath $agentPidPath) { $agentRecords += Get-Content -LiteralPath $agentPidPath | ConvertFrom-Json }
foreach ($agentEntry in $agentRecords) {
    $agentCurrent = Get-Process -Id $agentEntry.Id -ErrorAction SilentlyContinue
    $agentCommand = ($agentSnapshot | Where-Object ProcessId -eq $agentEntry.Id).CommandLine
    # Stop only managed records whose creation time AND exact script/config arguments match.
    if ($agentCurrent -and $agentCommand -and $agentCommand.Contains('"' + $agentScriptPath + '"') -and $agentCommand.Contains('"' + $agentConfigPath + '"') -and $agentCurrent.StartTime.ToUniversalTime().ToString('o') -eq ([datetime]$agentEntry.StartedAtUtc).ToUniversalTime().ToString('o')) {
        Stop-AgentTree -ProcessId $agentEntry.Id -StartedAt $agentCurrent.StartTime
    }
}
Write-Host 'Managed agent stopped. Files and enrollment are preserved.'
