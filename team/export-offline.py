"""Build Windows x64 offline dependencies exclusively from existing local files. No network calls."""
from pathlib import Path
import hashlib
import json
import subprocess
import zipfile
import os

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'team-export'

def main():
    runtime = json.loads(subprocess.check_output(['node','-p','JSON.stringify({platform:process.platform,arch:process.arch,nodeMajor:process.versions.node.split(".")[0]})'], text=True))
    if runtime != {'platform':'win32','arch':'x64','nodeMajor':'24'}:
        raise RuntimeError('Builder currently supports Node 24 / Windows x64 only')
    required = dict(line.split('==') for line in (ROOT/'team/requirements-lite.lock').read_text().splitlines() if line.strip())
    normalized = {(n.lower().replace('_','-'),v) for n,v in required.items()}
    wheels = {}
    cache = Path(os.environ['LOCALAPPDATA'])/'pip/Cache'
    for candidate in cache.rglob('*.body'):
        try:
            if not zipfile.is_zipfile(candidate): continue
            with zipfile.ZipFile(candidate) as archive:
                metadata = [n for n in archive.namelist() if n.endswith('.dist-info/METADATA')]
                if len(metadata) != 1: continue
                data = archive.read(metadata[0]).decode()
                name = next(line[6:] for line in data.splitlines() if line.startswith('Name: '))
                version = next(line[9:] for line in data.splitlines() if line.startswith('Version: '))
                key = (name.lower().replace('_','-'), version)
                if key not in normalized: continue
                wheel = archive.read(metadata[0].replace('METADATA','WHEEL')).decode()
                tags = [line[5:] for line in wheel.splitlines() if line.startswith('Tag: ')]
                tags = [t for t in tags if t in {'py3-none-any','py2-none-any','py3-none-win_amd64','cp313-cp313-win_amd64'}]
                if not tags: continue
                tag = next((t for t in tags if t.startswith('py3')), tags[0])
                filename = f'{name.replace("-","_")}-{version}-{tag}.whl'
                wheels[key] = (candidate, filename)
        except (OSError,ValueError,StopIteration,KeyError,zipfile.BadZipFile):
            continue
    missing = normalized - wheels.keys()
    if missing: raise RuntimeError(f'Missing cached wheels; no downloads attempted: {sorted(missing)}')
    source = OUT/'Nuvora-Team-Source.zip'
    target = OUT/'Nuvora-Team-Offline-Windows-x64.zip'
    entries = []
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED) as dst:
        for name in src.namelist(): dst.writestr(name, src.read(name))
        def add(name, data):
            dst.writestr('Nuvora-Team/'+name,data)
            entries.append({'path':name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)})
        for folder in ['backend','frontend']:
            package_root = ROOT/folder/'node_modules'
            if not package_root.is_dir(): raise RuntimeError(f'Missing {package_root}; no downloads attempted')
            for directory, dirs, files in os.walk(package_root):
                dirs[:] = sorted(d for d in dirs if not (Path(directory)/d).is_symlink())
                for filename in sorted(files):
                    file = Path(directory)/filename
                    if file.is_symlink(): raise RuntimeError(f'Unexpected dependency symlink: {file}')
                    add(file.relative_to(ROOT).as_posix(),file.read_bytes())
            for name in ['package.json','package-lock.json']:
                file = ROOT/folder/name
                entries.append({'path':file.relative_to(ROOT).as_posix(),'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'bytes':file.stat().st_size})
        lock = ROOT/'team/requirements-lite.lock'
        entries.append({'path':'team/requirements-lite.lock','sha256':hashlib.sha256(lock.read_bytes()).hexdigest(),'bytes':lock.stat().st_size})
        for file, filename in wheels.values(): add('.team-offline/wheels/'+filename,file.read_bytes())
        manifest = {**runtime, 'python':'3.13 x64', 'files':entries, 'network_downloads_during_build':0}
        dst.writestr('Nuvora-Team/.team-offline/manifest.json',json.dumps(manifest,indent=2))
        dst.writestr('Nuvora-Team/OFFLINE-START-HERE.txt','Windows x64 + Node 24 + Python 3.13 x64 + local MongoDB must already be installed. Run Setup Team Offline.cmd, NOT Setup Team.cmd. Then Start Team.cmd. Read team/LOW-INTERNET.ar.md. No model weights included.\n')
    with zipfile.ZipFile(target) as archive:
        assert archive.testzip() is None
        assert not any('/.env' in n or '/.team-runtime/' in n or '/.git/' in n for n in archive.namelist())
    report = {'path':str(target),'bytes':target.stat().st_size,'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'files_verified_by_setup':len(entries),'downloaded_bytes':0}
    (OUT/'offline-report.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(report))

if __name__ == '__main__': main()
