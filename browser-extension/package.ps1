$ErrorActionPreference = 'Stop'
$extensionRoot = $PSScriptRoot
$publicRoot = Join-Path (Split-Path $extensionRoot -Parent) 'frontend/public'
New-Item -ItemType Directory -Force -Path $publicRoot | Out-Null
$extensionFiles = @('manifest.json', 'background.js', 'destination-rules.js', 'website-adapters.js', 'website-protection.js', 'panel.html', 'panel.css', 'panel.js', 'README.md', 'extension-id.txt') | ForEach-Object { Join-Path $extensionRoot $_ }
Compress-Archive -LiteralPath $extensionFiles -DestinationPath (Join-Path $publicRoot 'easp-browser-extension.zip') -Force
Write-Host 'Browser extension package updated.'
