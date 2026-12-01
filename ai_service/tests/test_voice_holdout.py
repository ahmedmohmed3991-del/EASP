"""Small file integration tests for the independent holdout gate; no voice model."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from scipy.io import wavfile

from evaluate_voice_holdout import main, validate_holdout


class VoiceHoldoutTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.rows = []
        for index, label in enumerate(("bonafide", "spoof")):
            path = self.root / f"{index}.wav"
            wavfile.write(path, 16000, (.1 * np.sin(np.arange(16000) * (.03 + index * .01))).astype(np.float32))
            self.rows.append({
                "id": str(index), "path": path.name,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "label": label,
                "speaker_id": f"speaker-{index}", "utterance_id": f"utterance-{index}",
                "source": "synthetic test fixture only", "language": "synthetic-tone",
                "label_evidence": "fixture test; not a labeled speech recording",
                "evaluation_permitted": True, "never_used_for_tuning": True, "generator": "test-tone",
            })
        self.manifest = self.root / "holdout.json"
        self.excluded = self.root / "excluded.json"
        self.excluded.write_text(json.dumps({"samples": []}), "utf-8")

    def validate(self):
        self.manifest.write_text(json.dumps({"purpose": "voice-holdout", "samples": self.rows}), "utf-8")
        return validate_holdout(self.manifest, [self.excluded])

    def test_validated_report_does_not_load_model_or_claim_accuracy(self):
        self.validate()
        output = self.root / "report.json"
        with patch("sys.argv", ["holdout", "--manifest", str(self.manifest), "--output", str(output),
                                "--validate-only"]), patch("evaluate_voice_holdout.FROZEN", self.excluded):
            main()
        report = json.loads(output.read_text("utf-8"))
        self.assertEqual(report["validated"], 2)
        self.assertFalse(report["inference_performed"])
        self.assertNotIn("metrics", report)

    def test_reserved_audio_cannot_become_holdout(self):
        self.excluded.write_text(json.dumps({"samples": [self.rows[0]]}), "utf-8")
        with self.assertRaisesRegex(ValueError, "Overlap"):
            self.validate()

    def test_reencoded_speaker_and_utterance_overlap_are_rejected(self):
        for field in ("speaker_id", "utterance_id"):
            with self.subTest(field=field):
                self.excluded.write_text(json.dumps({"samples": [{"sha256": "different-file",
                                                                  field: self.rows[0][field].upper()}]}), "utf-8")
                with self.assertRaisesRegex(ValueError, field):
                    self.validate()

    def test_permission_and_tuning_use_are_explicit(self):
        for field in ("evaluation_permitted", "never_used_for_tuning"):
            with self.subTest(field=field):
                self.rows[0][field] = False
                with self.assertRaisesRegex(ValueError, "declaration"):
                    self.validate()
                self.rows[0][field] = True

    def test_malformed_audio_is_rejected_even_when_hash_matches(self):
        path = self.root / self.rows[0]["path"]
        path.write_bytes(b"this is not a WAV file")
        self.rows[0]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        with self.assertRaises(ValueError):
            self.validate()

    def test_modified_audio_cannot_reuse_old_checksum(self):
        (self.root / self.rows[0]["path"]).write_bytes(b"modified")
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.validate()

    def test_duplicate_content_is_rejected_after_relabeling(self):
        self.rows[1]["path"] = self.rows[0]["path"]
        self.rows[1]["sha256"] = self.rows[0]["sha256"]
        with self.assertRaisesRegex(ValueError, "Duplicate audio"):
            self.validate()

    def test_silent_audio_cannot_enter_evaluation(self):
        path = self.root / self.rows[0]["path"]
        wavfile.write(path, 16000, np.zeros(16000, dtype=np.float32))
        self.rows[0]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        with self.assertRaisesRegex(ValueError, "silent"):
            self.validate()

    def test_both_classes_and_generator_provenance_are_required(self):
        self.rows[1]["generator"] = None
        with self.assertRaisesRegex(ValueError, "generator"):
            self.validate()
        self.rows[1]["label"] = "bonafide"
        with self.assertRaisesRegex(ValueError, "both genuine"):
            self.validate()


if __name__ == "__main__":
    unittest.main()
