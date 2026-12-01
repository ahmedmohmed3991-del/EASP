import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import numpy as np
import torch
from voice_deepfake.detector import RawNet2VoiceDetector
from voice_deepfake.rawnet2 import RawNet2


class VoiceMappingTests(unittest.TestCase):
    def test_long_recording_tail_is_included_in_model_inspection(self):
        observed = []
        detector = RawNet2VoiceDetector.__new__(RawNet2VoiceDetector)
        detector.cnn_loaded = False
        detector.rawnet_loaded = True
        detector.device = 'cpu'
        def model(tensor, **kwargs):
            observed.append(tensor.numpy()[0].copy())
            return torch.tensor([[.2, .8]])
        detector.rawnet_model = model
        signal = np.arange(100000, dtype=np.float32)
        detector.analyze_audio(signal)
        expected = signal[-1] - signal.mean()
        self.assertTrue(any(window[-1] == expected for window in observed))

    def test_checkpoint_forward_matches_official_reference_signal(self):
        # Golden probabilities were generated independently by the official
        # ASVspoof 2021 model, not by this project's computation graph.
        previous_threads = torch.get_num_threads()
        torch.set_num_threads(2)
        try:
            model = RawNet2(device='cpu').eval()
            checkpoint = Path(__file__).resolve().parent.parent / 'models/rawnet2_asvspoof.pth'
            model.load_state_dict(torch.load(checkpoint, map_location='cpu', weights_only=True))
            signal = (np.sin(np.arange(64600, dtype=np.float32) * .07) * .1 +
                      np.cos(np.arange(64600, dtype=np.float32) * .013) * .04)
            with torch.no_grad():
                actual = model(torch.tensor(signal).unsqueeze(0), is_test=True).numpy()[0]
            np.testing.assert_allclose(actual, [0.0006592614226974547, 0.9993407130241394], atol=2e-5, rtol=0)
        finally:
            torch.set_num_threads(previous_threads)

    def test_official_spoof_class_is_zero_for_short_and_windowed_audio(self):
        for values, expected in [([0.8, 0.2], True), ([0.2, 0.8], False)]:
            detector = RawNet2VoiceDetector.__new__(RawNet2VoiceDetector)
            detector.cnn_loaded = False
            detector.rawnet_loaded = True
            detector.device = 'cpu'
            detector.rawnet_model = lambda *args, **kwargs: torch.tensor([values])
            for length in [16000, 100000]:
                with self.subTest(values=values, length=length):
                    result = detector.analyze_audio(np.zeros(length, dtype=np.float32))
                    self.assertEqual(result['is_deepfake'], expected)
                    self.assertAlmostEqual(result['spoof_score'], values[0])

    def test_unknown_checkpoint_is_rejected_before_loading_or_cnn_fallback(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'unverified.pth'
            file.write_bytes(b'unknown synthetic checkpoint')
            with patch('voice_deepfake.detector.torch.load') as loader:
                detector = RawNet2VoiceDetector(weights_path=str(file))
            loader.assert_not_called()
            self.assertFalse(detector.model_loaded)
            self.assertFalse(detector.cnn_loaded)
            self.assertIn('mapping', detector.init_error)


if __name__ == '__main__':
    unittest.main()
