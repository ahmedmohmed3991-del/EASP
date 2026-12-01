$ErrorActionPreference = 'Stop'
$gatewayRoot = Split-Path -Parent (Split-Path -Parent $gatewayRoot)
$gatewayManifest = Join-Path $gatewayRoot '.gateway-runtime/processes.jsonl'
if (!(Test-Path -LiteralPath $gatewayManifest)) { Write-Host 'No gateway process manifest found.'; return }
$gatewaySnapshot = @(Get-CimInstance Win32_Process)
function Stop-GatewayTree {
    param([int]$ProcessId, [datetime]$StartedAt)
    foreach ($gatewayChild in $gatewaySnapshot | Where-Object { $_.ParentProcessId -eq $ProcessId -and $_.CreationDate -ge $StartedAt }) {
        $gatewayChildProcess = Get-Process -Id $gatewayChild.ProcessId -ErrorAction SilentlyContinue
        if ($gatewayChildProcess -and $gatewayChildProcess.StartTime -is [datetime] -and [Math]::Abs(($gatewayChildProcess.StartTime - $gatewayChild.CreationDate).TotalSeconds) -lt 1) {
            Stop-GatewayTree -ProcessId $gatewayChild.ProcessId -StartedAt $gatewayChildProcess.StartTime
        }
    }
    $gatewayCurrent = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($gatewayCurrent -and $gatewayCurrent.StartTime -is [datetime] -and $gatewayCurrent.StartTime.ToUniversalTime().ToString('o') -eq $StartedAt.ToUniversalTime().ToString('o')) {
        Stop-Process -Id $ProcessId -ErrorAction SilentlyContinue
    }
}
Get-Content -LiteralPath $gatewayManifest | ForEach-Object {
    $gatewayEntry = $_ | ConvertFrom-Json
    $gatewayProcess = Get-Process -Id $gatewayEntry.Id -ErrorAction SilentlyContinue
    # PID reuse must never stop an unrelated process.
    if ($gatewayProcess -and $gatewayProcess.StartTime -is [datetime] -and $gatewayProcess.StartTime.ToUniversalTime().ToString('o') -eq ([datetime]$gatewayEntry.StartedAtUtc).ToUniversalTime().ToString('o')) {
        Stop-GatewayTree -ProcessId $gatewayEntry.Id -StartedAt $gatewayProcess.StartTime
    }
}
Write-Host 'Managed gateway processes stopped. MongoDB, downloaded models and event data were preserved.'
