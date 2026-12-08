"""T37: the evidence folder copies, hashes and refuses to look complete when something is missing."""

import tempfile
import unittest
from pathlib import Path

from assemble_evidence import assemble


class EvidenceFolder(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.root = Path(self.scratch.name)
        for name, content in (('matrix.csv', 'cell_id\nP1\n'), ('manifest.jsonl', '{"path": "a"}\n'),
                              ('base.jsonl', '{"cell_id": "P1"}\n'), ('cur.jsonl', '{"cell_id": "P1"}\n'),
                              ('results.md', '# Results\n')):
            (self.root / name).write_text(content, encoding='utf-8')
        (self.root / 'fixtures').mkdir()
        (self.root / 'fixtures' / 'case.json').write_text('{}', encoding='utf-8')

    def tearDown(self):
        self.scratch.cleanup()

    def paths(self):
        return {'matrix': self.root / 'matrix.csv', 'manifest': self.root / 'manifest.jsonl',
                'baseline_run': self.root / 'base.jsonl', 'current_run': self.root / 'cur.jsonl',
                'tables': self.root / 'results.md', 'fixtures': self.root / 'fixtures'}

    def test_every_artefact_is_copied_with_a_hash_and_a_command(self):
        readme = assemble(self.paths(), self.root / 'evidence')
        text = readme.read_text(encoding='utf-8')
        self.assertIn('sha256', text)
        self.assertIn('scripts/matrix/validate_matrix.py', text)
        self.assertTrue((self.root / 'evidence' / 'fixtures' / 'case.json').exists())
        self.assertTrue((self.root / 'evidence' / 'matrix.csv').exists())

    def test_a_missing_artefact_stops_the_run(self):
        paths = self.paths()
        paths['tables'] = self.root / 'nope.md'
        with self.assertRaises(SystemExit):
            assemble(paths, self.root / 'evidence2')
        self.assertFalse((self.root / 'evidence2' / 'README.md').exists())


if __name__ == '__main__':
    unittest.main()
