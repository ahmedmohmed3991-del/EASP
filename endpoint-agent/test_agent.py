import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

spec = importlib.util.spec_from_file_location('easp_agent', Path(__file__).with_name('agent.py'))
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)


class AgentTests(unittest.TestCase):
    def test_origin_requires_https_remotely_and_rejects_credentials(self):
        self.assertEqual(agent.origin('http://localhost:3080/'), 'http://localhost:3080')
        for value in ['http://external.example', 'https://user:secret@example.test', 'https://example.test/path', 'file:///tmp']:
            with self.assertRaises(ValueError):
                agent.origin(value)

    def test_reads_only_bounded_direct_child_documents(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file = root / 'sample.txt'
            file.write_bytes(b'synthetic')
            self.assertEqual(agent.read_document(file, root), b'synthetic')
            nested = root / 'nested'; nested.mkdir()
            inner = nested / 'inner.txt'; inner.write_text('synthetic')
            with self.assertRaises(ValueError):
                agent.read_document(inner, root)
            file.write_bytes(b'x' * (agent.MAX_BYTES + 1))
            with self.assertRaises(ValueError):
                agent.read_document(file, root)

    def test_stability_content_change_and_private_restart_journal(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(agent, 'decrypt_token', return_value='synthetic-device-credential'), patch.object(agent.time, 'sleep'):
            folder = Path(directory) / 'watched'; folder.mkdir()
            file = folder / 'private-name.txt'; file.write_text('Synthetic confidential text')
            config = {'origin': 'http://localhost:3080', 'folder': str(folder), 'tokenProtected': 'synthetic', 'stateFile': str(Path(directory) / 'journal.json')}
            monitor = agent.Agent(config)
            with patch.object(monitor, 'request', return_value={'data': {'status': 'COMPLETED', 'classification': 'CONFIDENTIAL', 'action': 'BLOCK'}}) as request:
                monitor.tick(); self.assertEqual(request.call_count, 0)
                monitor.tick(); self.assertEqual(request.call_count, 1)
                monitor.tick(); self.assertEqual(request.call_count, 1)
                file.write_text('Changed synthetic text'); monitor.tick(); monitor.tick(); self.assertEqual(request.call_count, 2)
            journal = Path(config['stateFile']).read_text()
            for value in ['private-name', 'Synthetic confidential text', 'Changed synthetic text', 'synthetic-device-credential']:
                self.assertNotIn(value, journal)
            resumed = agent.Agent(config)
            with patch.object(resumed, 'request') as request:
                resumed.tick(); resumed.tick(); request.assert_not_called()
                file.unlink(); resumed.tick(); request.assert_not_called()
                self.assertEqual(agent.Agent(config).state, {})

    def test_redirects_do_not_forward_device_authorization(self):
        reached = []
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                if self.path == '/redirect':
                    self.send_response(307); self.send_header('Location', '/destination'); self.end_headers()
                else:
                    reached.append(self.headers.get('Authorization')); self.send_response(200); self.end_headers()
            def log_message(self, *args):
                pass
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            opener = urllib.request.build_opener(agent.NoRedirect())
            with self.assertRaises(urllib.error.HTTPError):
                opener.open(urllib.request.Request('http://127.0.0.1:' + str(server.server_port) + '/redirect', data=b'synthetic', headers={'Authorization': 'Bearer synthetic'}), timeout=2)
            self.assertEqual(reached, [])
        finally:
            server.shutdown(); server.server_close(); thread.join()

    def test_policy_revision_rescans_unchanged_files_and_nested_paths_are_distinct(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(agent, 'decrypt_token', return_value='synthetic'), patch.object(agent.time, 'sleep'):
            root = Path(directory) / 'watched'; root.mkdir()
            (root / 'nested').mkdir()
            (root / 'same.txt').write_text('public notes')
            (root / 'nested' / 'same.txt').write_text('public notes')
            config = {'origin': 'http://localhost:3080', 'folder': str(root), 'selectedSubfolders': ['nested'], 'tokenProtected': 'test', 'stateFile': str(Path(directory) / 'journal.json')}
            monitor = agent.Agent(config)
            with patch.object(monitor, 'request', return_value={'data': {'status': 'COMPLETED', 'classification': 'PUBLIC', 'action': 'ALLOW'}}) as request:
                monitor.tick(); monitor.tick(); self.assertEqual(request.call_count, 2)
                self.assertEqual(len(monitor.state), 2)
                monitor.policy_revision = 'f' * 64
                monitor.tick(); self.assertEqual(request.call_count, 4)
                monitor.tick(); self.assertEqual(request.call_count, 4)

    def test_offline_retry_journal_survives_restart_without_content_and_missing_folder(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(agent, 'decrypt_token', return_value='synthetic'), patch.object(agent.time, 'sleep'):
            root = Path(directory) / 'watched'; root.mkdir()
            file = root / 'private-name.txt'; file.write_text('private document content')
            config = {'origin': 'http://localhost:3080', 'folder': str(root), 'tokenProtected': 'test', 'stateFile': str(Path(directory) / 'journal.json')}
            monitor = agent.Agent(config)
            with patch.object(monitor, 'request', side_effect=OSError('Offline')):
                monitor.tick(); monitor.tick()
            self.assertEqual(len(monitor.state), 1)
            self.assertFalse(next(iter(monitor.state.values()))['completed'])
            resumed = agent.Agent(config)
            with patch.object(resumed, 'request', return_value={'data': {'status': 'COMPLETED', 'classification': 'PUBLIC', 'action': 'ALLOW'}}) as request:
                resumed.tick(); resumed.tick(); self.assertEqual(request.call_count, 1)
            root.rename(Path(directory) / 'temporarily-unavailable')
            resumed.tick(); self.assertEqual(len(resumed.state), 1)
            journal = Path(config['stateFile']).read_text()
            self.assertNotIn('private document content', journal); self.assertNotIn('private-name', journal)


if __name__ == '__main__':
    unittest.main()
