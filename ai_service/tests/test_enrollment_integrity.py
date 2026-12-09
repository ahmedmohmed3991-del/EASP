"""Voice enrolment integrity: profile degradation under telephone compression, and abstention."""

import unittest

import numpy as np

import enrollment_integrity as integrity


def sample(offset=0.0, scale=1.0):
    return {"f0": 120.0 + offset * scale, "formant": 800.0 + offset * 4.0 * scale, "jitter": 0.02}


def clean_set(offsets=(-1.0, 0.0, 1.0)):
    return [sample(offset) for offset in offsets]


class CompressionTests(unittest.TestCase):
    def test_the_telephone_copy_keeps_the_clip_and_stays_close_to_it(self):
        sr = 16000
        time_axis = np.arange(sr) / sr
        signal = 0.4 * np.sin(2 * np.pi * 450 * time_axis)
        compressed = integrity.telephone_roundtrip(signal, sr)
        self.assertEqual(len(compressed), len(signal))
        self.assertLess(float(np.mean(np.abs(compressed - signal))), 0.05)


class FeatureTests(unittest.TestCase):
    def test_feature_keys_are_stable_and_reject_bad_input(self):
        self.assertEqual(integrity.feature_keys({"b": 1.0, "a": 2.0, "label": "x"}), ["a", "b"])
        with self.assertRaises(ValueError):
            integrity.feature_keys({"label": "only text"})
        with self.assertRaises(ValueError):
            integrity.feature_keys(None)

    def test_spread_is_zero_for_identical_samples(self):
        self.assertEqual(integrity.within_spread([sample(), sample()]), 0.0)
        self.assertGreater(integrity.within_spread(clean_set()), 0.0)


class DriftTests(unittest.TestCase):
    def test_drift_is_measured_in_clean_spreads(self):
        clean = clean_set()
        same = integrity.centroid_drift(clean, clean)
        self.assertEqual(same["drift"], 0.0)
        moved = integrity.centroid_drift(clean, [sample(2.0) for _ in range(3)])
        self.assertGreater(moved["drift"], 1.5)
        self.assertGreater(moved["distance"], 0.0)


class AssessmentTests(unittest.TestCase):
    def test_a_profile_that_survives_compression_is_kept(self):
        cohort = [{"f0": 220.0, "formant": 1100.0, "jitter": 0.05}]
        result = integrity.assess(clean=clean_set(), compressed=[sample(0.2) for _ in range(3)],
                                  cohort=cohort, samples=3, duration_seconds=45.0)
        self.assertEqual(result["status"], "ENROLL_OK")
        self.assertIsNotNone(result["margin"]["clean"])
        self.assertGreater(result["margin"]["compressed"], 0.0)

    def test_a_profile_that_moves_too_far_is_degraded(self):
        cohort = [{"f0": 400.0, "formant": 2000.0, "jitter": 0.09}]
        result = integrity.assess(clean=clean_set(), compressed=[sample(4.0) for _ in range(3)], cohort=cohort)
        self.assertEqual(result["status"], "DEGRADED")
        self.assertGreater(result["drift"]["drift"], 1.0)
        self.assertIn("moved", result["reasons"][0])

    def test_a_profile_that_collides_with_another_speaker_is_abstained_from(self):
        cohort = [{"f0": 120.05, "formant": 800.2, "jitter": 0.02}]
        result = integrity.assess(clean=clean_set(), compressed=[sample(0.1) for _ in range(3)], cohort=cohort)
        self.assertEqual(result["status"], "ABSTAIN")
        self.assertIn("no closer to its own speaker", result["reasons"][-1])

    def test_too_little_enrolment_audio_is_abstained_from(self):
        few = integrity.assess(clean=clean_set(), compressed=clean_set(), samples=2)
        self.assertEqual(few["status"], "ABSTAIN")
        self.assertIn("enrolment samples", few["reasons"][0])
        short = integrity.assess(clean=clean_set(), compressed=clean_set(), samples=3, duration_seconds=9.0)
        self.assertEqual(short["status"], "ABSTAIN")
        self.assertIn("enrolment audio", short["reasons"][0])
        self.assertEqual(integrity.assess(clean=[], compressed=[])["status"], "ABSTAIN")
        self.assertEqual(integrity.assess(clean=clean_set(), compressed=[])["status"], "ABSTAIN")

    def test_features_must_match_between_the_two_sets(self):
        with self.assertRaises(ValueError):
            integrity.assess(clean=clean_set(), compressed=[{"f0": 120.0}])

    def test_without_a_cohort_the_margin_is_unknown_not_assumed(self):
        result = integrity.assess(clean=clean_set(), compressed=[sample(0.1) for _ in range(3)])
        self.assertEqual(result["status"], "ENROLL_OK")
        self.assertIsNone(result["margin"]["clean"])
        self.assertIsNone(result["margin"]["compressed"])


if __name__ == "__main__":
    unittest.main()
