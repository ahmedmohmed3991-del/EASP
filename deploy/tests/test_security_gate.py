import importlib.util
from pathlib import Path
import unittest
import tempfile
import hashlib

spec = importlib.util.spec_from_file_location("security_scan", Path(__file__).resolve().parents[1] / "security_scan.py")
scanner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scanner)


class SecurityGateTests(unittest.TestCase):
    def test_review_is_invalid_after_code_rule_or_expiry_change(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            file = root / 'example.py'
            file.write_text('safe code', 'utf-8')
            finding = {'path': 'example.py', 'check_id': 'audit', 'start': {'line': 1}}
            report = {'results': [finding], 'errors': [], 'paths': {'scanned': ['example.py']}}
            review = {'path': 'example.py', 'rule': 'audit', 'line': 1,
                      'sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
                      'reason': 'reviewed fixed command', 'reviewer': 'test', 'expires': '2099-01-01'}
            self.assertEqual(scanner.gate_status(report, [review], root), 0)
            for change in [{'rule': 'different'}, {'expires': '2000-01-01'}, {'line': 2}]:
                self.assertEqual(scanner.gate_status(report, [{**review, **change}], root), 1)
            file.write_text('changed code', 'utf-8')
            self.assertEqual(scanner.gate_status(report, [review], root), 1)
    def test_findings_and_partial_scan_errors_never_pass(self):
        clean = {"results": [], "errors": [], "paths": {"scanned": ["example.py"]}}
        self.assertEqual(scanner.gate_status(clean), 0)
        self.assertEqual(scanner.gate_status({**clean, "results": [{"check_id": "synthetic-finding"}]}), 1)
        self.assertEqual(scanner.gate_status({**clean, "errors": [{"type": "Timeout"}]}), 2)

    def test_missing_or_malformed_reports_never_pass(self):
        for report in [None, {}, {"results": [], "errors": []}, {"results": [], "errors": [], "paths": {"scanned": []}},
                       {"results": {}, "errors": [], "paths": {"scanned": ["example.py"]}}]:
            self.assertNotEqual(scanner.gate_status(report), 0)


if __name__ == "__main__":
    unittest.main()
