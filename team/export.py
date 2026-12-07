"""Create a small allowlisted source archive; never export runtime state or Git history."""
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'team-export'
FOLDERS = ['frontend', 'backend', 'ai_service', 'browser-extension', 'endpoint-agent', 'team', 'deploy']
SKIP = {'node_modules', 'venv', '.venv', '__pycache__', '.pytest_cache', '.ruff_cache', 'dist', 'build', '.git'}
SUFFIXES = {'.js','.jsx','.cjs','.mjs','.json','.css','.html','.svg','.py','.txt','.md','.yml','.yaml','.toml','.lock','.ps1','.cmd','.bat','.png','.jpg','.ico','.pdf','.xlsx','.conf'}
ROOT_FILES = ['.gitignore','Setup Team.cmd','Setup Team Offline.cmd','Start Team.cmd','Team Login.cmd',
              'docs/evaluation/delivery-latest.json', 'docs/current-graduation-claims.md',
              'Open Nuvora Assistant.cmd', 'start-nuvora-assistant.ps1', 'docs/nuvora-local-assistant.ar.md',
              'docs/expert-round-2026-10-23.ar.md', 'docs/review-improvements-2026-10-23.ar.md']

def selected():
    files = [ROOT / name for name in ROOT_FILES]
    omitted = []
    for folder in FOLDERS:
        for current, dirs, names in __import__('os').walk(ROOT / folder):
            dirs[:] = sorted(d for d in dirs if d not in SKIP and not (Path(current)/d).is_symlink())
            for name in sorted(names):
                file = Path(current) / name
                relative = file.relative_to(ROOT).as_posix()
                if file.is_symlink() or name.startswith('.env') or (file.suffix.lower() not in SUFFIXES and not name.startswith('Dockerfile') and name not in {'.dockerignore', 'Caddyfile'}) or file.stat().st_size > 2*1024*1024:
                    omitted.append(relative)
                    continue
                # Source/config metadata only in models; never ship binary weights.
                if relative.startswith('ai_service/models/') and file.suffix not in {'.json','.py','.md'}:
                    omitted.append(relative)
                    continue
                files.append(file)
    return sorted(set(files)), omitted

def main():
    files, omitted = selected()
    records = []
    OUT.mkdir(exist_ok=True)
    target = OUT / 'Nuvora-Team-Source.zip'
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
        for file in files:
            data = file.read_bytes()
            relative = file.relative_to(ROOT).as_posix()
            archive.writestr('Nuvora-Team/' + relative, data)
            records.append({'path':relative,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
        manifest = {'files':records, 'omitted_files':omitted, 'excluded_directories':sorted(SKIP),
                    'excluded_roots':['.git','.gateway-runtime','.team-runtime','backups','data','backend-dotnet','backend-dotnet.Tests'],
                    'note':'No model weights, real databases, credentials or installed dependencies. Install prerequisites and run Setup Team.cmd. Source-only AI work requires integration machine for actual inference.'}
        archive.writestr('Nuvora-Team/SOURCE-MANIFEST.json', json.dumps(manifest, ensure_ascii=False, indent=2))
        archive.writestr('Nuvora-Team/START-HERE.txt', 'Read team/README.ar.md first. Install Node + Python + MongoDB. Run Setup Team.cmd then Start Team.cmd. Team Login.cmd shows local credentials.\n')
    with zipfile.ZipFile(target) as archive:
        assert archive.testzip() is None
        for required in ['backend/src/models/User.js', 'frontend/src/App.jsx', 'docs/evaluation/delivery-latest.json', 'team/requirements-lite.lock', 'team/dev.cjs']:
            assert 'Nuvora-Team/' + required in archive.namelist(), required
        for name in archive.namelist():
            parts = Path(name).parts
            assert not any(p in SKIP or p in {'.team-runtime','.gateway-runtime'} or p.startswith('.env') for p in parts), name
            assert Path(name).suffix not in {'.safetensors','.pt','.pth','.onnx','.zip','.bin'}, name
    report = {'archive':str(target), 'files':len(records), 'source_bytes':sum(r['bytes'] for r in records),
              'zip_bytes':target.stat().st_size, 'zip_sha256':hashlib.sha256(target.read_bytes()).hexdigest(), 'omitted_files':omitted}
    (OUT/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))

if __name__ == '__main__':
    main()
