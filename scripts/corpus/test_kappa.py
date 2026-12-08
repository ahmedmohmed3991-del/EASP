"""Reproduce the reviewed 20-item kappa control."""

import json
from pathlib import Path
import tempfile
import unittest

from kappa import annotations, cohen_kappa


class KappaControlTest(unittest.TestCase):
    def test_twenty_items_with_balanced_marginals(self):
        left = "A" * 10 + "B" * 10
        right = "B" + "A" * 9 + "A" + "B" * 9
        with tempfile.TemporaryDirectory() as directory:
            files = [Path(directory) / name for name in ("left.jsonl", "right.jsonl")]
            for path, labels in zip(files, (left, right), strict=True):
                rows = (json.dumps({"fixture_id": f"control-{i}", "label": label})
                        for i, label in enumerate(labels))
                path.write_text("\n".join(rows) + "\n", encoding="utf-8")
            self.assertAlmostEqual(cohen_kappa(*(annotations(path) for path in files)), 0.8)


if __name__ == "__main__":
    unittest.main()
