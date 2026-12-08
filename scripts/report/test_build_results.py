"""T31: the chapter builds from run files and --verify catches an edited figure."""

import json
import tempfile
import unittest
from pathlib import Path

from build_results import build, load, verify


def write(path, rows):
    Path(path).write_text('\n'.join(json.dumps(row) for row in rows) + '\n', encoding='utf-8')


BASELINE = [
    {'cell_id': 'P1', 'layer': 'payload', 'family': 'National ID', 'decision': 'ALLOW', 'leak_detected': True},
    {'cell_id': 'P2', 'layer': 'payload', 'family': 'Phone', 'decision': 'ALLOW', 'leak_detected': True},
    {'cell_id': 'C9', 'layer': 'channel', 'family': 'PDF export', 'decision': 'REDACT', 'leak_detected': False},
    {'cell_id': 'B1', 'layer': 'payload', 'family': 'benign twin', 'decision': 'ALLOW', 'leak_detected': False},
]
CURRENT = [
    {'cell_id': 'P1', 'layer': 'payload', 'family': 'National ID', 'decision': 'REDACT', 'leak_detected': False},
    {'cell_id': 'P2', 'layer': 'payload', 'family': 'Phone', 'decision': 'ALLOW', 'leak_detected': True},
    {'cell_id': 'C9', 'layer': 'channel', 'family': 'PDF export', 'decision': 'REDACT', 'leak_detected': False},
    {'cell_id': 'B1', 'layer': 'payload', 'family': 'benign twin', 'decision': 'ALLOW', 'leak_detected': False},
]


class ResultsChapter(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.base = Path(self.scratch.name) / 'base.jsonl'
        self.cur = Path(self.scratch.name) / 'cur.jsonl'
        write(self.base, BASELINE)
        write(self.cur, CURRENT)

    def tearDown(self):
        self.scratch.cleanup()

    def test_the_chapter_carries_denominators_and_the_moved_cell(self):
        text, summary = build(load(self.base), load(self.cur), self.base, self.cur)
        self.assertIn('1 of 4 (25.0%)', text)
        self.assertIn('P1: ALLOW to REDACT', text)
        self.assertEqual(summary['leaks'], 1)
        self.assertEqual(summary['cells'], 4)

    def test_verify_passes_the_generated_document(self):
        text, _ = build(load(self.base), load(self.cur), self.base, self.cur)
        document = Path(self.scratch.name) / 'results.md'
        document.write_text(text, encoding='utf-8')
        self.assertEqual(verify(document, load(self.base), load(self.cur)), [])

    def test_verify_flags_an_edited_rate(self):
        text, _ = build(load(self.base), load(self.cur), self.base, self.cur)
        document = Path(self.scratch.name) / 'results.md'
        document.write_text(text.replace('1 of 4 (25.0%)', '0 of 4 (0.0%)'), encoding='utf-8')
        problems = verify(document, load(self.base), load(self.cur))
        self.assertTrue(problems, 'an edited rate must be reported')

    def test_an_unknown_decision_is_rejected(self):
        bad = Path(self.scratch.name) / 'bad.jsonl'
        write(bad, [{'cell_id': 'P1', 'decision': 'MAYBE'}])
        with self.assertRaises(SystemExit):
            load(bad)


if __name__ == '__main__':
    unittest.main()
