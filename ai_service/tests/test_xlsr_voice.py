import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import torch

from voice_deepfake.xlsr import XLSRVoiceDetector, fake_label_index, windows, WINDOW
from voice_deepfake.detector import create_voice_detector


class XLSRTests(unittest.TestCase):
    def detector(self, outputs):
        detector = XLSRVoiceDetector.__new__(XLSRVoiceDetector)
        detector.model_loaded = True
        detector.device = "cpu"
        detector.fake_index = 1
        detector.extractor = lambda audio, **kwargs: {"input_values": torch.tensor(audio)[None, :]}
        iterator = iter(outputs)
        detector.model = lambda **kwargs: SimpleNamespace(logits=torch.tensor([next(iterator)], dtype=torch.float32))
        return detector

    def test_explicit_labels_only(self):
        self.assertEqual(fake_label_index({"0": "real", "1": "fake"}), 1)
        self.assertEqual(fake_label_index({0: "fake", 1: "real"}), 0)
        for labels in ({0: "LABEL_0", 1: "LABEL_1"}, {0: "real"}, {0: "fake", 1: "fake"}):
            with self.assertRaises(ValueError):
                fake_label_index(labels)

    def test_windows_cover_the_tail_and_no_gaps(self):
        for length in (8000, WINDOW, WINDOW + 1, 2 * WINDOW, 2 * WINDOW + 123):
            chunks = list(windows(np.arange(length)))
            self.assertEqual(chunks[-1][-1], length - 1)
            np.testing.assert_array_equal(np.unique(np.concatenate(chunks)), np.arange(length))
            self.assertTrue(all(len(chunk) <= WINDOW for chunk in chunks))

    def test_fake_second_segment_is_not_hidden_by_real_first_segment(self):
        detector = self.detector([[8, -8], [-8, 8]])
        result = detector.analyze_audio(np.sin(np.arange(WINDOW * 2) * .1))
        self.assertTrue(result["is_deepfake"])
        self.assertEqual(result["window_count"], 2)
        self.assertEqual(result["analyzed_seconds"], 10)
        self.assertEqual(result["calibration_status"], "unverified")

    def test_real_label_and_invalid_results(self):
        signal = np.sin(np.arange(16000) * .1)
        self.assertFalse(self.detector([[8, -8]]).analyze_audio(signal)["is_deepfake"])
        for audio in ([], np.zeros(16000), [float("nan")] * 16000, np.ones((16000, 2))):
            self.assertFalse(self.detector([]).analyze_audio(audio)["success"])
        for output in ([float("nan"), 0], [1, 2, 3]):
            self.assertFalse(self.detector([output]).analyze_audio(signal)["success"])
        self.assertFalse(self.detector([]).analyze_audio(signal, 44100)["success"])

    def test_unavailable_checkpoint_does_not_produce_a_heuristic_verdict(self):
        detector = XLSRVoiceDetector(model_dir="missing-test-model")
        self.assertFalse(detector.model_loaded)
        self.assertFalse(detector.analyze_audio(np.ones(16000))["success"])

    def test_explicit_legacy_rollback_and_invalid_selection(self):
        with patch.dict("os.environ", {"VOICE_MODEL": "rawnet2"}), \
                patch("voice_deepfake.detector.RawNet2VoiceDetector", return_value="legacy"):
            self.assertEqual(create_voice_detector(), "legacy")
        with patch.dict("os.environ", {"VOICE_MODEL": "unknown"}):
            with self.assertRaises(ValueError):
                create_voice_detector()


if __name__ == "__main__":
    unittest.main()
