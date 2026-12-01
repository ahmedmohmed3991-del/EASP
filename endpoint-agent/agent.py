"""Opt-in, direct-child folder monitoring. No model calls, quarantine or raw-content journal."""
import argparse
import base64
import ctypes
from ctypes import wintypes
import hashlib
import hmac
import json
import os
from pathlib import Path
import time
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid

FORMATS = {'.txt', '.csv', '.pdf', '.docx', '.png', '.jpg', '.jpeg'}
MAX_BYTES = 2 * 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def decrypt_token(encoded):
    if os.name != 'nt':
        raise RuntimeError('Windows DPAPI is required')
    class Blob(ctypes.Structure):
        _fields_ = [('length', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]
    raw = base64.b64decode(encoded, validate=True)
    source = ctypes.create_string_buffer(raw)
    incoming = Blob(len(raw), ctypes.cast(source, ctypes.POINTER(ctypes.c_ubyte)))
    outgoing = Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    crypt.CryptUnprotectData.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    crypt.CryptUnprotectData.restype = wintypes.BOOL
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if not crypt.CryptUnprotectData(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(outgoing)):
        raise RuntimeError('Device credential cannot be decrypted by this Windows account')
    try:
        return ctypes.string_at(outgoing.data, outgoing.length).decode('utf-8')
    finally:
        ctypes.memset(outgoing.data, 0, outgoing.length)
        kernel.LocalFree(outgoing.data)


def origin(value):
    url = urllib.parse.urlsplit(value)
    if url.username or url.password or url.query or url.fragment or url.path not in ('', '/') or not url.hostname:
        raise ValueError('Gateway must be an origin')
    if url.scheme != 'https' and not (url.scheme == 'http' and url.hostname in {'localhost', '127.0.0.1'}):
        raise ValueError('Remote agents require HTTPS')
    return value.rstrip('/')


def private_ref(key, value):
    return hmac.new(key, value, hashlib.sha256).hexdigest()


def read_document(file, root, allow_nested=False):
    # Reject symbolic links and Windows reparse points; never traverse subdirectories.
    root_stat = root.lstat()
    if root.is_symlink() or getattr(root_stat, 'st_file_attributes', 0) & 0x400:
        raise ValueError('Watched folder cannot be a link')
    before = file.lstat()
    if file.is_symlink() or getattr(before, 'st_file_attributes', 0) & 0x400 or not file.is_file() or file.suffix.lower() not in FORMATS or before.st_size > MAX_BYTES:
        raise ValueError('Unsupported file')
    resolved_root = root.resolve()
    if not file.resolve().is_relative_to(resolved_root) or (not allow_nested and file.resolve().parent != resolved_root):
        raise ValueError('File escaped monitored folder')
    for parent in [root, *file.relative_to(root).parents]:
        candidate = parent if parent.is_absolute() else root / parent
        info = candidate.lstat()
        if candidate.is_symlink() or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise ValueError('Linked folder refused')
    with file.open('rb') as handle:
        opened = os.fstat(handle.fileno())
        if (opened.st_ino, opened.st_dev) != (before.st_ino, before.st_dev):
            raise ValueError('File changed during inspection')
        data = handle.read(MAX_BYTES + 1)
        after = os.fstat(handle.fileno())
    current = file.lstat()
    if len(data) > MAX_BYTES or (after.st_size, after.st_mtime_ns, after.st_ino) != (before.st_size, before.st_mtime_ns, before.st_ino) or current.st_ino != before.st_ino or file.is_symlink() or getattr(current, 'st_file_attributes', 0) & 0x400:
        raise ValueError('File changed during inspection')
    return data


def multipart(data, extension, scan_id, file_ref):
    boundary = 'EASP' + uuid.uuid4().hex
    chunks = []
    for name, value in [('scanId', scan_id), ('fileRef', file_ref)]:
        chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="document{extension}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode())
    chunks.extend([data, f'\r\n--{boundary}--\r\n'.encode()])
    return b''.join(chunks), 'multipart/form-data; boundary=' + boundary


class Agent:
    def __init__(self, config):
        self.gateway = origin(config['origin'])
        self.root = Path(config['folder']).absolute()
        self.token = decrypt_token(config['tokenProtected'])
        self.key = self.token.encode()
        selected = config.get('selectedSubfolders', [])
        if not isinstance(selected, list) or len(selected) > 20 or any(not isinstance(p, str) or not p or Path(p).is_absolute() or Path(p).drive or '..' in Path(p).parts for p in selected):
            raise ValueError('Choose at most 20 relative subfolders')
        self.folders = [self.root] + [self.root / p for p in selected]
        self.policy_revision = 'legacy'
        self.retry_counts = {}
        self.state_path = Path(config['stateFile'])
        self.opener = urllib.request.build_opener(NoRedirect())
        try:
            self.state = json.loads(self.state_path.read_text('utf-8'))
        except (OSError, ValueError):
            self.state = {}
        self.stability = {}
        self.retry_at = {}
        self.health = 'READY'
        self.last_heartbeat = 0
        self.monitored_files = 0
        self.stopped = False

    def heartbeat(self):
        while not self.stopped:
            try:
                result = self.request('heartbeat', json.dumps({'health': self.health, 'monitoredFiles': self.monitored_files, 'queuedFiles': sum(not r.get('completed', False) for r in list(self.state.values()))}).encode())
                revision = result.get('policyRevision')
                if isinstance(revision, str) and len(revision) == 64:
                    self.policy_revision = revision
            except urllib.error.HTTPError as error:
                if error.code == 401:
                    self.stopped = True
                else:
                    self.health = 'GATEWAY_UNAVAILABLE'
            except (OSError, ValueError):
                self.health = 'GATEWAY_UNAVAILABLE'
            for _ in range(30):
                if self.stopped:
                    break
                time.sleep(1)

    def request(self, route, body, content_type='application/json'):
        request = urllib.request.Request(self.gateway + '/api/v1/endpoints/' + route, data=body, headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': content_type}, method='POST')
        with self.opener.open(request, timeout=180) as response:
            return json.loads(response.read(1024 * 1024))

    def save(self):
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.state_path.with_suffix('.tmp')
        temporary.write_text(json.dumps(self.state), encoding='utf-8')
        temporary.replace(self.state_path)

    def tick(self):
        now = time.monotonic()
        self.health = 'READY'
        try:
            root_stat = self.root.lstat()
            if self.root.is_symlink() or getattr(root_stat, 'st_file_attributes', 0) & 0x400:
                raise OSError('Linked folder refused')
            files = []
            for folder in self.folders:
                if not folder.resolve().is_relative_to(self.root.resolve()):
                    raise OSError('Folder escaped root')
                for parent in [folder, *folder.parents]:
                    if parent == self.root.parent:
                        break
                    info = parent.lstat()
                    if parent.is_symlink() or getattr(info, 'st_file_attributes', 0) & 0x400:
                        raise OSError('Linked folder refused')
                for candidate in folder.iterdir():
                    if candidate.suffix.lower() in FORMATS and candidate not in files:
                        files.append(candidate)
                    if len(files) >= 1000:
                        break
                if len(files) >= 1000:
                    break
        except OSError:
            files = []
            self.health = 'FOLDER_UNAVAILABLE'
            return  # Preserve retry journal while a folder is unavailable.
        self.monitored_files = len(files)
        active_refs = set()
        for file in files:
            if self.stopped:
                return
            reference = private_ref(self.key, str(file.relative_to(self.root)).encode('utf-8'))
            active_refs.add(reference)
            try:
                stat = file.lstat()
                signature = (stat.st_size, stat.st_mtime_ns)
                if self.stability.get(reference) != signature:
                    self.stability[reference] = signature
                    continue
                if now < self.retry_at.get(reference, 0):
                    self.health = 'INSPECTION_UNAVAILABLE'
                    continue
                data = read_document(file, self.root, allow_nested=True)
                revision = self.policy_revision
                digest = private_ref(self.key, data)
                previous = self.state.get(reference, {})
                if previous.get('digest') == digest and previous.get('completed') and previous.get('policyRevision', 'legacy') == revision:
                    continue
                scan_id = previous.get('scanId') if previous.get('digest') == digest and previous.get('policyRevision', 'legacy') == revision else None
                scan_id = scan_id or str(uuid.uuid4())
                self.state[reference] = {'digest': digest, 'scanId': scan_id, 'completed': False, 'policyRevision': revision}
                self.save()
                payload, content_type = multipart(data, file.suffix.lower(), scan_id, reference)
                result = self.request('scan', payload, content_type)['data']
                if result.get('status') != 'COMPLETED':
                    raise ValueError('Inspection incomplete')
                self.state[reference]['completed'] = True
                self.retry_counts.pop(reference, None)
                self.retry_at.pop(reference, None)
                self.save()
                self.health = 'READY'
                print('File inspected:', result['classification'], result['action'], 'reference', reference[:12], flush=True)
                time.sleep(1.2)  # Stay below the server's per-device request budget.
            except urllib.error.HTTPError as error:
                self.health = 'INSPECTION_UNAVAILABLE'
                self.retry_counts[reference] = min(5, self.retry_counts.get(reference, 0) + 1)
                self.retry_at[reference] = now + min(900, 30 * 2 ** self.retry_counts[reference])
                if error.code in (409, 503):
                    self.state.pop(reference, None)
                    self.save()
                if error.code == 401:
                    raise RuntimeError('Device revoked or owner disabled; agent stopped') from None
            except (OSError, ValueError, KeyError):
                self.health = 'INSPECTION_UNAVAILABLE'
                self.retry_counts[reference] = min(5, self.retry_counts.get(reference, 0) + 1)
                self.retry_at[reference] = now + min(900, 30 * 2 ** self.retry_counts[reference])
        # Removed-file entries contain only opaque references; prune the local journal.
        retained = {k: v for k, v in self.state.items() if k in active_refs}
        if len(retained) != len(self.state):
            self.state = retained
            self.save()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path, required=True)
    args = parser.parse_args()
    try:
        agent = Agent(json.loads(args.config.read_text('utf-8-sig')))
        print('EASP endpoint agent ready. Monitoring configured folder only; no file changes.', flush=True)
        threading.Thread(target=agent.heartbeat, daemon=True).start()
        while not agent.stopped:
            agent.tick()
            time.sleep(3)
    except KeyboardInterrupt:
        pass
    except Exception:
        print('Agent stopped. Check enrollment, folder access or gateway health.', flush=True)
        raise SystemExit(1)
