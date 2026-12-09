"""Exact data matching over the 100 registered synthetic identifiers.

Patterns catch shapes; these values have no shape at all, so the only way to find them is to hold
them. The registry is synthetic and committed, and the tests check the three things that make exact
matching trustworthy: every value is found, a value is never found inside a longer token, and the
folded forms of the same value are found too.
"""

import json
import tempfile
import unittest
from pathlib import Path

from dlp.engine import DLPEngine
from dlp.exact import DEFAULT_REGISTRY, ExactMatcher

REGISTRY = json.loads(DEFAULT_REGISTRY.read_text(encoding="utf-8"))["identifiers"]


def exact_hits(result):
    return [entity for entity in result["entities"] if entity["entity_type"].startswith("EXACT_")]


class RegistryTest(unittest.TestCase):
    def test_hundred_unique_synthetic_identifiers(self):
        self.assertEqual(len(REGISTRY), 100)
        self.assertEqual(len({row["value"] for row in REGISTRY}), 100)
        self.assertEqual({row["label"] for row in REGISTRY}, {"EMPLOYEE_ID", "ACCOUNT", "DEVICE", "CONTRACT"})


class MatchingTest(unittest.TestCase):
    def setUp(self):
        self.engine = DLPEngine()

    def test_every_registered_value_is_found_once_at_its_own_span(self):
        for row in REGISTRY:
            text = f"Reference {row['value']} attached to the case file."
            found = exact_hits(self.engine.scan_and_redact(text))
            self.assertEqual(len(found), 1, row["value"])
            self.assertEqual(text[found[0]["start"]:found[0]["end"]], row["value"])
            self.assertEqual(found[0]["entity_type"], f"EXACT_{row['label']}")

    def test_a_value_inside_a_longer_token_is_not_a_match(self):
        text = "Reference XNUV-EMP-00012 and NUV-EMP-0001Q were mentioned, not the identifier."
        self.assertEqual(exact_hits(self.engine.scan_and_redact(text)), [])

    def test_lowercase_and_arabic_digits_fold_to_the_registered_value(self):
        lower = "please settle invoice nuv-con-0007 today"
        found = exact_hits(self.engine.scan_and_redact(lower))
        self.assertEqual(len(found), 1)
        self.assertEqual(lower[found[0]["start"]:found[0]["end"]], "nuv-con-0007")
        arabic = "please settle invoice NUV-CON-٠٠٠٧ today"
        found = exact_hits(self.engine.scan_and_redact(arabic))
        self.assertEqual(len(found), 1)
        self.assertEqual(arabic[found[0]["start"]:found[0]["end"]], "NUV-CON-٠٠٠٧")
        self.assertEqual(found[0]["entity_type"], "EXACT_CONTRACT")

    def test_benign_prose_and_unregistered_lookalikes_stay_clean(self):
        for text in ["The team reviewed the report and shared the summary.",
                     "Our contract covers the next quarter.",
                     "NUV-CON-9999 and NUV-EMP-0100 are not registered values."]:
            self.assertEqual(exact_hits(self.engine.scan_and_redact(text)), [], text)

    def test_the_redaction_replaces_the_value_and_keeps_the_original_mapping(self):
        text = "Pay employee NUV-EMP-0012 from account NUV-ACC-0003."
        result = self.engine.scan_and_redact(text)
        self.assertNotIn("NUV-EMP-0012", result["redacted_text"])
        self.assertNotIn("NUV-ACC-0003", result["redacted_text"])
        originals = {mapping["original_value"] for mapping in result["mappings"]}
        self.assertEqual(originals, {"NUV-EMP-0012", "NUV-ACC-0003"})
        self.assertTrue(result["has_sensitive_data"])

    def test_an_override_registry_is_honoured(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "registry.json"
            path.write_text(json.dumps({"identifiers": [{"value": "ZETA-9001", "label": "PROJECT_CODE"}]}), encoding="utf-8")
            matcher = ExactMatcher(path)
            hits = matcher.scan("code ZETA-9001 and code NUV-EMP-0001")
            self.assertEqual([hit["entity_type"] for hit in hits], ["EXACT_PROJECT_CODE"])


if __name__ == "__main__":
    unittest.main()
