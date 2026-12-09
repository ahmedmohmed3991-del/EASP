"""Telephony robustness evaluation: channel conditions, error rates, calibration and abstention."""

import unittest

import numpy as np

import telephony_robustness as harness


def tone(seconds=2.0, sr=16000, freq=440.0, amplitude=0.5):
    time_axis = np.arange(int(seconds * sr)) / sr
    return amplitude * np.sin(2 * np.pi * freq * time_axis)


def speechlike(seconds=2.0, sr=16000):
    """Gated tone with a dither floor: something the quality gate can judge, unlike a flat tone."""
    signal = tone(seconds, sr)
    gate = ((np.arange(len(signal)) / sr) % 0.4) < 0.25
    return signal * gate + 0.001 * np.random.default_rng(5).normal(size=len(signal))


class ChannelTests(unittest.TestCase):
    def test_mu_law_round_trip_keeps_the_signal(self):
        signal = tone()
        restored = harness.mu_law_decode(harness.mu_law_encode(signal))
        self.assertEqual(restored.shape, signal.shape)
        self.assertLessEqual(float(np.max(np.abs(restored))), 1.0)
        self.assertLess(float(np.mean(np.abs(restored - signal))), 0.02)

    def test_resampling_keeps_the_duration(self):
        signal = tone(1.0)
        narrow = harness.resample_to(signal, 16000, 8000)
        self.assertEqual(len(narrow), 8000)
        self.assertAlmostEqual(len(harness.resample_to(narrow, 8000, 16000)) / 16000, 1.0, places=2)

    def test_band_limiting_removes_high_frequencies(self):
        signal = tone(1.0, freq=5000.0)
        limited = harness.band_limit(signal, 16000)
        self.assertLess(float(np.sqrt(np.mean(limited ** 2))), 0.05 * float(np.sqrt(np.mean(signal ** 2))))

    def test_noise_lands_near_the_requested_ratio(self):
        signal = tone()
        noisy = harness.add_noise(signal, 10.0, np.random.default_rng(1))
        noise = noisy - signal
        measured = 20 * np.log10(np.sqrt(np.mean(signal ** 2)) / np.sqrt(np.mean(noise ** 2)))
        self.assertAlmostEqual(measured, 10.0, delta=0.5)

    def test_conditions_keep_the_clip_length_and_reject_unknown_names(self):
        signal = tone()
        for condition in ("clean", "g711_ulaw", "resample_8k", "band_limited", "noise_10db", "ulaw_noise_10db"):
            output, rate = harness.apply_condition(signal, 16000, condition, np.random.default_rng(2))
            self.assertEqual(rate, 16000)
            self.assertAlmostEqual(len(output) / rate, len(signal) / 16000, places=2)
        self.assertEqual(len(harness.apply_condition(signal, 16000, "truncated")[0]) / 16000, 0.6)
        with self.assertRaises(ValueError):
            harness.apply_condition(signal, 16000, "satellite")


class AbstentionTests(unittest.TestCase):
    def test_short_noisy_and_clean_clips_are_judged_differently(self):
        clean = speechlike(2.0)
        self.assertEqual(harness.quality(clean, 16000), (True, []))
        self.assertIn("too_noisy", harness.quality(tone(2.0), 16000)[1], "a flat tone has no speech dynamics to judge")
        self.assertIn("too_short", harness.quality(tone(0.5), 16000)[1])
        very_noisy = harness.add_noise(clean, 0.0, np.random.default_rng(3))
        self.assertIn("too_noisy", harness.quality(very_noisy, 16000)[1])
        clipped = np.clip(clean * 40, -1, 1)
        self.assertIn("distorted", harness.quality(clipped, 16000)[1])


class MetricTests(unittest.TestCase):
    def test_error_rates_from_a_known_confusion_matrix(self):
        scores = [0.9, 0.8, 0.7, 0.2, 0.1, 0.05]
        labels = [1, 1, 0, 1, 0, 0]
        result = harness.error_rates(scores, labels)
        self.assertEqual((result["tp"], result["fp"], result["tn"], result["fn"]), (2, 1, 2, 1))
        self.assertAlmostEqual(result["false_acceptance_rate"], 1 / 3)
        self.assertAlmostEqual(result["false_rejection_rate"], 1 / 3)
        self.assertAlmostEqual(result["accuracy"], 4 / 6)

    def test_equal_error_rate_for_separable_and_inseparable_scores(self):
        self.assertEqual(harness.eer([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0])["eer"], 0.0)
        self.assertEqual(harness.eer([0.5, 0.5, 0.5, 0.5], [1, 0, 1, 0])["eer"], 0.5)
        self.assertIsNone(harness.eer([], [])["eer"])
        self.assertIsNone(harness.eer([0.5, 0.6], [1, 1])["eer"])

    def test_calibration_error_separates_confident_and_overconfident_scores(self):
        self.assertLess(harness.ece([0.95, 0.05, 0.9, 0.1], [1, 0, 1, 0]), 0.1)
        self.assertGreater(harness.ece([0.95, 0.95, 0.9, 0.9], [0, 0, 0, 0]), 0.8)

    def test_percentiles_interpolate(self):
        self.assertEqual(harness.percentile([1, 2, 3, 4, 5], 0.5), 3)
        self.assertAlmostEqual(harness.percentile([1, 2], 0.5), 1.5)
        self.assertIsNone(harness.percentile([], 0.5))


class RunTests(unittest.TestCase):
    def test_a_full_run_reports_every_condition_and_says_what_it_is(self):
        corpus = harness.synthetic_corpus(count=2, seconds=1.4, seed=3)
        report = harness.run(conditions=("clean", "noise_0db", "truncated"), corpus=corpus)
        self.assertEqual(report["corpus"], "file")
        self.assertEqual(report["model"], "self-test tilt scorer")
        self.assertEqual(sorted(report["results"]), ["clean", "noise_0db", "truncated"])
        self.assertEqual(report["results"]["truncated"]["abstained"], report["results"]["truncated"]["clips"])
        self.assertIn("too_short", report["results"]["truncated"]["abstention_reasons"])
        self.assertEqual(report["results"]["noise_0db"]["scored"], 0)
        clean = report["results"]["clean"]
        self.assertEqual(clean["clips"], 4)
        self.assertIsNotNone(clean["eer"])
        self.assertIsNotNone(clean["latency_ms"]["p95"])
        self.assertEqual(clean["abstained"], 0)


if __name__ == "__main__":
    unittest.main()
