"""Preserve reviewed working-tree source without changing Git or live services.

Uses only the Python standard library. Model/runtime caches stay outside the
source archive; their file hashes and installed package versions are recorded.
"""

import argparse
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
from datetime import datetime, timezone
import zipfile


ROOT = Path(__file__).resolve().parents[2]
BLOCKED_PARTS = {".git", ".gateway-runtime", "node_modules", "venv", ".venv",
                 "__pycache__", "backups", "bin", "obj", "dist", ".pytest_cache"}
BLOCKED_SUFFIXES = {".log", ".pid", ".pyc", ".pem", ".key", ".pfx", ".p12",
                    ".db", ".sqlite", ".sqlite3", ".bak", ".zip", ".ipynb",
                    ".docx", ".pt", ".pth", ".onnx", ".safetensors", ".wav"}


def run(args):
    return subprocess.check_output(args, cwd=ROOT, stderr=subprocess.DEVNULL,
                                   timeout=45).decode("utf-8", errors="replace").strip()


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(4 * 1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def secret_values():
    # Read only local configuration, never print values or put them in manifests.
    found = set()
    for directory in (ROOT, ROOT / "backend", ROOT / "ai_service", ROOT / "frontend"):
        for path in directory.glob(".env*"):
            if "example" in path.name or not path.is_file():
                continue
            for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
                key, separator, value = line.partition("=")
                if separator and re.search(r"SECRET|PASSWORD|TOKEN|ENCRYPTION_KEY", key, re.I):
                    value = value.strip().strip("\"'")
                    public_default = (value.startswith("easp_dev_") or
                                      value == "0123456789abcdef" * 4 or
                                      value == "change_me_dev_password")
                    if len(value) >= 12 and not public_default:
                        found.add(value.encode())
                if separator and re.search(r"URI|URL", key, re.I):
                    match = re.search(r"://[^:/@]+:([^@]+)@", value)
                    if match and len(match[1]) >= 8 and match[1] != "change_me_dev_password":
                        found.add(match[1].encode())
    return found


def exclusion(name):
    path = Path(name)
    if any(part.lower() in BLOCKED_PARTS for part in path.parts):
        return "runtime, dependency, build or backup directory"
    if path.name.startswith(".env") and path.name != ".env.example":
        return "local environment configuration"
    if path.suffix.lower() in BLOCKED_SUFFIXES:
        return "model weight, private key, media, historical document or generated artifact"
    if name.startswith(("docs/reference/", "docs/previews/")):
        return "historical reference or rendered evidence"
    if name.startswith("data/") and name != "data/DATASETS.md":
        return "dataset outside source baseline"
    if path.suffix.lower() == ".pdf" and not name.startswith(("ai_service/tests/fixtures/", "frontend/public/demo/")):
        return "rendered report outside source baseline"
    return None


def safe_path(name):
    path = ROOT / name
    if path.is_symlink() or not path.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError("Source path leaves the checkout or is a symbolic link")
    for ancestor in [path, *path.parents]:
        if ancestor == ROOT:
            break
        if ancestor.is_symlink():
            raise ValueError("Source path traverses a symbolic link")
    return path


def python_environment(relative):
    executable = ROOT / relative
    if not executable.is_file():
        return {"executable": relative, "present": False}
    code = ("import sys,json,importlib.metadata as m; "
            "print(json.dumps({'version':sys.version.split()[0], 'packages':"
            "sorted([{'name':d.metadata.get('Name','unknown'),'version':d.version} "
            "for d in m.distributions()],key=lambda d:d['name'].lower())}))")
    try:
        result = json.loads(run([str(executable), "-c", code]))
        return {"executable": relative, "present": True, **result}
    except (subprocess.SubprocessError, ValueError):
        return {"executable": relative, "present": True, "inventory": "unavailable"}


def environment():
    tools = {}
    for label, command in {"node": ["node", "--version"],
                           "npm": ["npm.cmd", "--version"],
                           "docker_cli": ["docker", "--version"]}.items():
        try:
            tools[label] = run(command)
        except (OSError, subprocess.SubprocessError):
            tools[label] = "unavailable"
    python_paths = ["ai_service/venv/Scripts/python.exe",
                    ".gateway-runtime/venv/Scripts/python.exe",
                    ".gateway-runtime/security-checks/Scripts/python.exe"]
    packages = {}
    for component in ("backend", "frontend"):
        declared = json.loads((ROOT / component / "package.json").read_text())
        installed = {}
        for name in {**declared.get("dependencies", {}), **declared.get("devDependencies", {})}:
            path = ROOT / component / "node_modules" / name / "package.json"
            installed[name] = json.loads(path.read_text()).get("version") if path.is_file() else None
        packages[component] = installed
    return {"os": platform.platform(), "architecture": platform.machine(),
            "inventory_python": platform.python_version(), "tools": tools,
            "python_environments": [python_environment(p) for p in python_paths],
            "installed_direct_node_dependencies": packages}


def models():
    result = []
    locations = ["ai_service/models", ".gateway-runtime/arabic-ner",
                 ".gateway-runtime/similarity-model", ".gateway-runtime/whisper-base",
                 ".gateway-runtime/models/manifests"]
    seen = set()
    for location in locations:
        folder = ROOT / location
        if not folder.is_dir():
            result.append({"directory": location, "present": False})
            continue
        for path in sorted(folder.rglob("*")):
            if not path.is_file() or ".cache" in path.parts or path.is_symlink():
                continue
            if not path.resolve().is_relative_to(ROOT.resolve()):
                continue
            relative = path.relative_to(ROOT).as_posix()
            entry = {"path": relative, "bytes": path.stat().st_size, "sha256": digest(path)}
            if path.name == "provenance.json":
                metadata = json.loads(path.read_text())
                entry["provenance"] = {k: metadata[k] for k in ("model", "revision", "license", "scope") if k in metadata}
            result.append(entry)
            if "/models/manifests/" in relative:
                metadata = json.loads(path.read_text())
                for layer in [metadata.get("config", {}), *metadata.get("layers", [])]:
                    blob_digest = layer.get("digest", "")
                    if not re.fullmatch(r"sha256:[0-9a-f]{64}", blob_digest) or blob_digest in seen:
                        continue
                    seen.add(blob_digest)
                    blob = ROOT / ".gateway-runtime/models/blobs" / blob_digest.replace(":", "-")
                    blob_entry = {"path": blob.relative_to(ROOT).as_posix(), "present": blob.is_file(),
                                  "declared_digest": blob_digest}
                    if blob.is_file():
                        actual = digest(blob)
                        blob_entry.update(bytes=blob.stat().st_size, sha256=actual,
                                          declared_digest_matches=actual == blob_digest[7:])
                    result.append(blob_entry)
    return result


def verify(directory):
    manifest = json.loads((directory / "manifest.json").read_text())
    archive = directory / "source.zip"
    if digest(archive) != manifest["archive_sha256"]:
        raise ValueError("Archive digest mismatch")
    expected = {entry["path"]: entry for entry in manifest["source_files"]}
    with zipfile.ZipFile(archive) as handle:
        names = handle.namelist()
        if len(names) != len(set(names)) or set(names) != set(expected):
            raise ValueError("Archive file list mismatch")
        for name in names:
            data = handle.read(name)
            entry = expected[name]
            if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise ValueError("Archived source content mismatch")
        if handle.testzip() is not None:
            raise ValueError("Archive integrity failure")
    checkpoint_archive = manifest.get("native_checkpoint_archive")
    if checkpoint_archive:
        model_archive = directory / "native-checkpoints.zip"
        if digest(model_archive) != checkpoint_archive["sha256"]:
            raise ValueError("Checkpoint archive digest mismatch")
        model_entries = {entry["path"]: entry for entry in checkpoint_archive["files"]}
        with zipfile.ZipFile(model_archive) as handle:
            names = handle.namelist()
            if len(names) != len(set(names)) or set(names) != set(model_entries):
                raise ValueError("Checkpoint archive file list mismatch")
            for name in names:
                data = handle.read(name)
                entry = model_entries[name]
                if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
                    raise ValueError("Checkpoint content mismatch")
            if handle.testzip() is not None:
                raise ValueError("Checkpoint archive integrity failure")
    return len(expected)


def create():
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    destination = ROOT / "backups/source-baselines" / stamp
    destination.mkdir(parents=True, exist_ok=False)
    names = sorted(set(run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0")) - {""})
    secrets = secret_values()
    entries, skipped = [], []
    with zipfile.ZipFile(destination / "source.zip", "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for name in names:
            reason = exclusion(name)
            if reason:
                skipped.append({"path": name, "reason": reason})
                continue
            path = safe_path(name)
            if not path.is_file():
                skipped.append({"path": name, "reason": "absent from current working tree"})
                continue
            data = path.read_bytes()
            key_scan = data
            if name == "ai_service/tests/test_gateway_dlp.py":
                # Reviewed synthetic fixture, not a usable private key.
                synthetic_marker = b"-----BEGIN " + b"PRIVATE KEY-----\\nDEMO_ONLY_KEY_BODY"
                key_scan = key_scan.replace(synthetic_marker, b"SYNTHETIC_KEY_FIXTURE")
            if any(value in data for value in secrets) or re.search(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", key_scan):
                skipped.append({"path": name, "reason": "local secret match or private key marker"})
                continue
            archive.writestr(name, data)
            entries.append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    model_inventory = models()
    checkpoint_entries = [entry for entry in model_inventory if entry.get("path", "").startswith("ai_service/models/")]
    with zipfile.ZipFile(destination / "native-checkpoints.zip", "x", compression=zipfile.ZIP_STORED) as archive:
        for entry in checkpoint_entries:
            archive.write(safe_path(entry["path"]), entry["path"])
    manifest = {"format": 1, "created_utc": datetime.now(timezone.utc).isoformat(),
                "git_head": run(["git", "rev-parse", "HEAD"]),
                "git_branch": run(["git", "branch", "--show-current"]),
                "git_status": run(["git", "status", "--porcelain=v1"]).splitlines(),
                "source_files": entries, "excluded_git_candidates": skipped,
                "archive_sha256": digest(destination / "source.zip"),
                "environment": environment(), "model_files": model_inventory,
                "native_checkpoint_archive": {"sha256": digest(destination / "native-checkpoints.zip"), "files": checkpoint_entries},
                "limitations": ["No database, credentials or downloaded runtime/model cache backup; native checkpoints are saved separately.",
                                "Model checksums inventory installed files, not accuracy or origin authentication.",
                                "Local-secret comparison is scoped; public development defaults and one reviewed synthetic key fixture are allowed.",
                                "Historical notebooks, rendered guides/evidence and datasets are excluded.",
                                "No services started, dependencies changed or application tests run."]}
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    verified = verify(destination)
    report = {"directory": str(destination), "source_files": verified,
              "archive_bytes": (destination / "source.zip").stat().st_size,
              "archive_sha256": manifest["archive_sha256"],
              "native_checkpoint_files": len(checkpoint_entries),
              "native_checkpoint_bytes": (destination / "native-checkpoints.zip").stat().st_size,
              "secret_exclusions": [x["path"] for x in skipped if x["reason"] == "local secret match or private key marker"],
              "model_files": len(manifest["model_files"])}
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", type=Path, help="Verify an existing baseline directory")
    args = parser.parse_args()
    if args.verify:
        print(json.dumps({"verified_files": verify(args.verify.resolve())}))
    else:
        create()
