param(
  [ValidateSet(3080,3081)][int]$Port = 3080,
  [string[]]$SelectedSubfolders = @(),
  [switch]$EnableStartup,
  [switch]$DisableStartup
)
$ErrorActionPreference = 'Stop'
$agentRepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if ($EnableStartup -and $DisableStartup) { throw 'Choose EnableStartup or DisableStartup.' }
$agentConfigPath = Join-Path $agentRepoRoot ".gateway-runtime/endpoint-agent/config-$Port.json"
$agentConfig = Get-Content -LiteralPath $agentConfigPath -Raw | ConvertFrom-Json
$agentFolderRoot = [IO.Path]::GetFullPath($agentConfig.folder).TrimEnd('\')
if ($SelectedSubfolders.Count -gt 20) { throw 'Choose at most 20 subfolders.' }
foreach ($agentSubfolder in $SelectedSubfolders) {
  if ([IO.Path]::IsPathRooted($agentSubfolder) -or $agentSubfolder.Split('\','/') -contains '..') { throw 'Subfolders must be relative to the monitored folder.' }
  $agentCandidate = [IO.Path]::GetFullPath((Join-Path $agentFolderRoot $agentSubfolder))
  if (-not $agentCandidate.StartsWith($agentFolderRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Folder escaped monitored root.' }
  $agentItem = Get-Item -LiteralPath $agentCandidate
  if (-not $agentItem.PSIsContainer -or ($agentItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Choose a regular existing folder.' }
}
if ($PSBoundParameters.ContainsKey('SelectedSubfolders')) {
  $agentConfig | Add-Member -NotePropertyName selectedSubfolders -NotePropertyValue @($SelectedSubfolders) -Force
}
$agentConfig | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $agentConfigPath -Encoding utf8
$agentStartupPath = Join-Path ([Environment]::GetFolderPath('Startup')) "Nuvora Agent $Port.lnk"
if ($EnableStartup) {
  $agentShortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($agentStartupPath)
  $agentShortcut.TargetPath = (Get-Command powershell.exe).Source
  $agentShortcut.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'start-endpoint-agent.ps1') + '" -Port ' + $Port
  $agentShortcut.WorkingDirectory = $agentRepoRoot
  $agentShortcut.WindowStyle = 7
  $agentShortcut.Save()
}
if ($DisableStartup -and (Test-Path -LiteralPath $agentStartupPath)) { Remove-Item -LiteralPath $agentStartupPath }
Write-Host 'Monitoring configuration saved. Restart the agent to apply selected folders. Startup is current-user sign-in only.'
