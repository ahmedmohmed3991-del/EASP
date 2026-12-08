"""T33: the limitations list comes from the run file and refuses a cell with no stated cost."""

import json
import tempfile
import unittest
from pathlib import Path

from build_limitations import build, is_limitation


ROWS = [
    {'cell_id': 'P2', 'family': 'Phone', 'decision': 'ALLOW', 'leak_detected': True, 'failure_mode': 'value passed unchanged'},
    {'cell_id': 'P9', 'family': 'Person name', 'decision': 'OUT_OF_SCOPE', 'leak_detected': False, 'failure_mode': 'no name class in the protocol'},
    {'cell_id': 'P1', 'family': 'National ID', 'decision': 'REDACT', 'leak_detected': False},
]


class LimitationsChapter(unittest.TestCase):
    def test_only_red_and_out_of_scope_cells_are_listed(self):
        limited = [row for row in ROWS if is_limitation(row)]
        self.assertEqual([row['cell_id'] for row in limited], ['P2', 'P9'])

    def test_a_cell_without_a_cost_is_reported(self):
        text, missing = build(ROWS, {'P2': 'needs a name recogniser'}, 'run.jsonl')
        self.assertEqual(missing, ['P9'])
        self.assertIn('not stated', text)
        self.assertIn('value passed unchanged', text)

    def test_all_costs_supplied_means_nothing_missing(self):
        _, missing = build(ROWS, {'P2': 'a', 'P9': 'b'}, 'run.jsonl')
        self.assertEqual(missing, [])


if __name__ == '__main__':
    unittest.main()
