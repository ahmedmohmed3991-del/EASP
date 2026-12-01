param()
$ErrorActionPreference = 'Stop'
$scanRoot = Split-Path -Parent $PSScriptRoot
# Linux Semgrep avoids the Windows target-selection error seen in this review.
$scannerHome = (& wsl.exe -d Ubuntu --exec printenv HOME).Trim()
if ($LASTEXITCODE -ne 0 -or !$scannerHome.StartsWith('/')) { throw 'Unable to resolve the WSL scanner home.' }
$scanner = "$scannerHome/.local/share/nuvora-semgrep/bin/semgrep"
& wsl.exe -d Ubuntu --exec test -x $scanner
if ($LASTEXITCODE -ne 0) { throw 'Set up the isolated WSL scanner as described in docs/security-scan-2026-10-16.md.' }
foreach ($ruleFile in @('security-audit-rules.yml', 'owasp-top-ten-rules.yml')) {
    if (!(Test-Path -LiteralPath (Join-Path $scanRoot ".gateway-runtime/$ruleFile"))) {
        throw 'Download the official local rule snapshots as described in docs/security-scan-2026-10-16.md.'
    }
}
Push-Location $scanRoot
try {
    & wsl.exe -d Ubuntu --cd $scanRoot --exec python3 deploy/security_scan.py $scanner
    if ($LASTEXITCODE -ne 0) { throw "Semgrep did not complete successfully (exit $LASTEXITCODE)." }
    Write-Host 'Local results: .gateway-runtime/semgrep-security-latest.json. Review findings and scan errors before drawing conclusions.'
} finally { Pop-Location }
