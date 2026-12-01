import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

import numpy as np

from evaluate_voice_robustness import metrics, transform
from voice_training_data import validate_manifest


class VoiceExperimentTests(unittest.TestCase):
    def test_training_lifecycle_with_tiny_synthetic_model(self):
        """Exercise saving/selection/test without training the real voice model."""
        import torch
        from scipy.io import wavfile
        from safetensors import safe_open as real_safe_open
        from train_voice_head import main

        class TinyModel(torch.nn.Module):
            def __init__(self):
                super().__init__()
                self.wav2vec2 = torch.nn.Linear(2, 2)
                self.projector = torch.nn.Linear(2, 2)
                self.classifier = torch.nn.Linear(2, 2)

            def forward(self, input_values):
                return SimpleNamespace(logits=self.classifier(self.projector(self.wav2vec2(input_values))))

        model = TinyModel()
        baseline = {k: v.detach().clone() for k, v in model.state_dict().items()
                    if k.startswith(("projector.", "classifier."))}
        encoder_before = {k: v.detach().clone() for k, v in model.wav2vec2.state_dict().items()}

        def extractor(audio, **kwargs):
            return {"input_values": torch.tensor([[float(np.mean(audio)), float(np.std(audio))]])}

        def analyze(audio):
            with torch.no_grad():
                score = float(torch.softmax(model(**extractor(audio)).logits, -1)[0, 1])
            return {"success": True, "spoof_score": score}

        detector = SimpleNamespace(model=model, model_loaded=True, extractor=extractor, analyze_audio=analyze)

        class OriginalHead:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                pass

            def keys(self):
                return baseline.keys()

            def get_tensor(self, key):
                return baseline[key]

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            rows = []
            for index, (split, label) in enumerate((s, l) for s in ("train", "validation", "test")
                                                  for l in ("bonafide", "spoof")):
                audio_path = root / f"{index}.wav"
                wavfile.write(audio_path, 16000,
                              (np.sin(np.arange(16000) * (.02 + index * .01)) * .1).astype(np.float32))
                rows.append({"id": str(index), "path": audio_path.name, "split": split, "label": label,
                             "speaker_id": str(index), "utterance_id": str(index), "source": "unit-test",
                             "language": "synthetic-tone", "label_evidence": "artificial test only",
                             "training_permitted": True,
                             "sha256": hashlib.sha256(audio_path.read_bytes()).hexdigest()})
            manifest = root / "manifest.json"
            manifest.write_text(json.dumps({"purpose": "voice-training", "samples": rows}), "utf-8")
            output = root / "candidate"
            with patch("sys.argv", ["train", "--manifest", str(manifest), "--output", str(output), "--epochs", "1"]), \
                    patch("voice_deepfake.xlsr.XLSRVoiceDetector", return_value=detector), \
                    patch("safetensors.safe_open",
                          side_effect=lambda path, **kwargs: OriginalHead() if str(path).endswith("model.safetensors")
                          else real_safe_open(path, **kwargs)):
                main()
            report = json.loads((output / "report.json").read_text("utf-8"))
            self.assertTrue(report["complete"])
            self.assertEqual(report["candidate_test"]["metrics"]["total"], 2)
            self.assertTrue((output / "candidate-head.safetensors").exists())
            for key, value in model.wav2vec2.state_dict().items():
                torch.testing.assert_close(value, encoder_before[key])

    def test_error_is_not_genuine(self):
        result = metrics([{"success": False, "label": "spoof", "score": None},
                          {"success": True, "label": "bonafide", "score": .5}])
        self.assertEqual(result["errors"], 1)
        self.assertEqual(result["fp"], 1)
        self.assertIsNone(result["miss_rate"])

    def test_noise_is_reproducible_paired_and_twenty_db(self):
        audio = np.sin(np.arange(16000) * .1).astype(np.float32) * .1
        noisy = transform(audio, "noise20", 3)
        np.testing.assert_array_equal(noisy, transform(audio, "noise20", 3))
        snr = 10 * np.log10(np.mean(audio ** 2) / np.mean((noisy - audio) ** 2))
        self.assertAlmostEqual(float(snr), 20, places=3)
        for condition in ("clean", "telephone", "noise20_bandpass"):
            transformed = transform(audio, condition, 3)
            self.assertEqual(len(transformed), len(audio))
            self.assertTrue(np.isfinite(transformed).all())

    def test_manifest_rejects_leakage_and_missing_permission(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            rows = []
            for split in ("train", "validation", "test"):
                for label in ("bonafide", "spoof"):
                    name = f"{split}-{label}"
                    payload = name.encode()
                    (root / f"{name}.wav").write_bytes(payload)
                    rows.append({"id": name, "path": f"{name}.wav", "split": split,
                                 "label": label, "sha256": hashlib.sha256(payload).hexdigest(),
                                 "speaker_id": name, "utterance_id": name, "language": "ar",
                                 "source": "unit-fixture", "label_evidence": "unit-fixture",
                                 "training_permitted": True})
            manifest = root / "manifest.json"
            def write():
                manifest.write_text(json.dumps({"purpose": "voice-training", "samples": rows}), "utf-8")
            write()
            self.assertEqual(len(validate_manifest(manifest)), 6)
            rows[2]["speaker_id"] = rows[0]["speaker_id"]
            write()
            with self.assertRaisesRegex(ValueError, "leakage"):
                validate_manifest(manifest)
            rows[2]["speaker_id"] = rows[2]["id"]
            rows[0]["training_permitted"] = False
            write()
            with self.assertRaisesRegex(ValueError, "permission"):
                validate_manifest(manifest)


if __name__ == "__main__":
    unittest.main()
