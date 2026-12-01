"""Run a local Semgrep scan over an explicit, bounded source-file inventory."""
import json
import os
from pathlib import Path
import subprocess
import sys
import hashlib
from datetime import date

ROOT = Path(__file__).resolve().parent.parent
TARGETS = ('backend/src', 'frontend/src', 'ai_service', 'endpoint-agent',
           'browser-extension', 'backend-dotnet', 'deploy')
SKIP = {'node_modules', 'venv', '.venv', 'bin', 'obj', 'tests', '__pycache__',
        '.pytest_cache', 'dist', 'build', '.git', 'security-rules'}
EXTENSIONS = {'.py', '.js', '.jsx', '.ts', '.tsx', '.cjs', '.mjs', '.cs', '.yml', '.yaml'}


def gate_status(report, reviews=None, root=ROOT):
    """A report is not a pass if findings, scan errors or no scanned files remain."""
    if not isinstance(report, dict):
        return 2
    results, errors = report.get('results'), report.get('errors')
    scanned = report.get('paths', {}).get('scanned') if isinstance(report.get('paths'), dict) else None
    if not isinstance(results, list) or not isinstance(errors, list) or not isinstance(scanned, list) or not scanned:
        return 2
    if errors:
        return 2
    pending = unreviewed(results, reviews or [], root)
    return 1 if pending else 0


def unreviewed(results, reviews, root=ROOT):
    """A reviewed finding is allowed only for the exact rule, line and file bytes."""
    pending = []
    for result in results:
        name = result.get('path', '').replace('\\', '/')
        file = (root / name).resolve()
        checksum = hashlib.sha256(file.read_bytes()).hexdigest() if file.is_file() and file.is_relative_to(root.resolve()) else None
        matched = any(
            review.get('path') == name and review.get('rule') == result.get('check_id')
            and review.get('line') == result.get('start', {}).get('line')
            and checksum is not None and review.get('sha256') == checksum
            and review.get('reason') and review.get('reviewer')
            and str(review.get('expires', '')) >= date.today().isoformat()
            for review in reviews)
        if not matched:
            pending.append(result)
    return pending


def main():
    if len(sys.argv) != 2:
        print('Usage: python deploy/security_scan.py <semgrep executable>', file=sys.stderr)
        return 2
    os.chdir(ROOT)
    paths = []
    for target in TARGETS:
        for directory, folders, files in os.walk(target):
            folders[:] = [name for name in folders if name not in SKIP and
                          Path(directory, name).as_posix() != 'ai_service/models']
            for name in files:
                path = Path(directory, name)
                if (path.suffix in EXTENSIONS or name.startswith('Dockerfile')) and not (
                    name.startswith('test_') or '.test.' in name
                ):
                    paths.append(path.as_posix())
    paths.sort()
    runtime = ROOT / '.gateway-runtime'
    runtime.mkdir(exist_ok=True)
    (runtime / 'semgrep-targets.json').write_text(json.dumps(paths, indent=2), encoding='utf-8')
    print(f'Scanning {len(paths)} explicitly selected source files.', flush=True)
    command = [sys.argv[1], 'scan', '--config', 'deploy/security-rules/security-audit-rules.yml',
               '--config', 'deploy/security-rules/owasp-top-ten-rules.yml', '--metrics', 'off',
               '--disable-version-check', '--no-git-ignore', '--jobs', '2', '--timeout', '10',
               '--json', '--output', '.gateway-runtime/semgrep-security-latest.json', *paths]
    result = subprocess.run(command, check=False)
    if result.returncode:
        return result.returncode
    report = json.loads((runtime / 'semgrep-security-latest.json').read_text(encoding='utf-8'))
    scanned = len(report.get('paths', {}).get('scanned', []))
    print(json.dumps({'selected': len(paths), 'scanned': scanned,
                      'findings': len(report.get('results', [])),
                      'errors': len(report.get('errors', []))}), flush=True)
    policy = ROOT / 'deploy/security-reviewed-findings.json'
    reviews = json.loads(policy.read_text('utf-8')) if policy.exists() else []
    status = gate_status(report, reviews)
    gate = {'status': 'PASS_WITH_REVIEWED_FINDINGS' if status == 0 and report.get('results') else 'PASS' if status == 0 else 'FAIL',
            'raw_findings': len(report.get('results', [])),
            'unreviewed_findings': len(unreviewed(report.get('results', []), reviews)),
            'scan_errors': len(report.get('errors', []))}
    (runtime / 'semgrep-security-gate.json').write_text(json.dumps(gate, indent=2), 'utf-8')
    print(json.dumps(gate), flush=True)
    return status


if __name__ == '__main__':
    raise SystemExit(main())
