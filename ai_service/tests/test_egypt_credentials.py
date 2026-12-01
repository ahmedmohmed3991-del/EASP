import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

from dlp.engine import DLPEngine
from dlp.recognizers import scan_patterns


class EgyptianCredentialRegression(unittest.TestCase):
    def test_authored_set_preserves_exact_unicode_spans_and_redacts_values(self):
        path = Path(__file__).resolve().parents[2] / "backend/src/data/evaluation/egypt-credentials-v1.json"
        cases = json.loads(path.read_text(encoding="utf-8"))
        with patch.dict(os.environ, {"ARABIC_NER_PATH": ""}):
            engine = DLPEngine()
            for case in cases:
                with self.subTest(case=case["id"]):
                    result = engine.scan_and_redact(case["text"])
                    actual = [(row["entity_type"], case["text"][row["start"]:row["end"]]) for row in result["entities"]]
                    self.assertEqual(actual, [tuple(entity) for entity in case["entities"]])
                    for _, value in case["entities"]:
                        self.assertNotIn(value, result["redacted_text"])
                    self.assertTrue(all(row["category"] == "CREDENTIAL" for row in result["entities"]))

    def test_code_rule_does_not_truncate_long_or_alphanumeric_values(self):
        for text in ["كود التحقق:123456789", "رمز التحقق:123456abc", "كود التحقق:123", "الرقم السري هو غير معروف"]:
            with self.subTest(text=text):
                self.assertFalse(any(row["entity_type"] == "CREDENTIAL_FIELD" for row in scan_patterns(text)))


if __name__ == "__main__":
    unittest.main()
