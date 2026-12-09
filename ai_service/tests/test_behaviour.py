"""Caller behaviour risk features: amount, urgency, unfamiliar payee and deviation."""

import unittest

from risk_engine import behaviour


class AmountTests(unittest.TestCase):
    def test_no_history_uses_absolute_size(self):
        self.assertEqual(behaviour.amount_features(None)["risk"], 0.0)
        self.assertAlmostEqual(behaviour.amount_features(25_000)["risk"], 0.25)
        self.assertEqual(behaviour.amount_features(10_000_000)["risk"], 1.0)

    def test_history_gives_ratio_and_robust_deviation(self):
        history = [2000, 2500, 1800, 3000, 2200]
        normal = behaviour.amount_features(2400, history)
        self.assertLess(normal["risk"], 0.15)
        self.assertAlmostEqual(normal["ratio"], round(2400 / 2200, 4))
        large = behaviour.amount_features(400_000, history)
        self.assertEqual(large["risk"], 1.0)
        self.assertGreater(large["robust_z"], 3)

    def test_flat_history_still_flags_a_larger_amount(self):
        flat = behaviour.amount_features(9000, [1000, 1000, 1000])
        self.assertEqual(flat["robust_z"], 6.0)
        self.assertGreater(flat["risk"], 0.9)
        self.assertLess(behaviour.amount_features(500, [1000, 1000])["risk"], 0.1, "half the usual amount stays low")


class PayeeTests(unittest.TestCase):
    def test_unfamiliar_payee_outranks_a_known_one(self):
        self.assertEqual(behaviour.payee_features(False)["risk"], 0.85)
        self.assertEqual(behaviour.payee_features(None)["risk"], 0.5)
        self.assertEqual(behaviour.payee_features(True, 1)["risk"], 0.45)
        self.assertEqual(behaviour.payee_features(True, 4)["risk"], 0.1)


class WordingTests(unittest.TestCase):
    def test_urgency_counts_english_and_arabic_terms(self):
        self.assertEqual(behaviour.urgency_features("please send it")["risk"], 0.0)
        self.assertGreater(behaviour.urgency_features("this is urgent, do it immediately")["risk"], 0.6)
        self.assertGreater(behaviour.urgency_features("التحويل عاجل ومطلوب فورا")["risk"], 0.6)
        self.assertEqual(behaviour.urgency_features("urgent immediately right now act now")["risk"], 1.0)

    def test_a_short_deadline_adds_urgency(self):
        calm = behaviour.urgency_features("kindly transfer", None)
        rushed = behaviour.urgency_features("kindly transfer", 10)
        self.assertEqual(calm["risk"], 0.0)
        self.assertAlmostEqual(rushed["risk"], 0.4)
        self.assertEqual(behaviour.urgency_features("urgent immediately", 5)["risk"], 1.0)

    def test_authority_claims_are_counted(self):
        self.assertEqual(behaviour.authority_features("hello there")["risk"], 0.0)
        self.assertAlmostEqual(behaviour.authority_features("I am the manager")["risk"], 0.5)
        self.assertEqual(behaviour.authority_features("I am the manager and the CEO asked")["risk"], 1.0)
        self.assertEqual(behaviour.authority_features("النيابة طلبت التحويل")["risk"], 0.5)


class DeviationTests(unittest.TestCase):
    def test_hours_and_amount_raise_deviation(self):
        self.assertEqual(behaviour.deviation_features(11)["risk"], 0.0)
        self.assertEqual(behaviour.deviation_features(23)["risk"], 0.5)
        self.assertTrue(behaviour.deviation_features(23)["outside_usual_hours"])
        self.assertEqual(behaviour.deviation_features(None)["risk"], 0.0)
        self.assertEqual(behaviour.deviation_features(11, amount_risk=0.9)["risk"], 0.6)


class FeatureVectorTests(unittest.TestCase):
    def test_vector_matches_the_engine_feature_order(self):
        features = behaviour.build_behaviour_features({"transfer_amount": 1200, "amount_history": [1000, 1500, 1200],
                                                       "payee_known": False, "transcript": "urgent", "call_hour": 2,
                                                       "deepfake_score": 0.8, "credential_score": 0.2,
                                                       "dlp_entity_count": 4})
        self.assertEqual(tuple(features["feature_vector"].keys()), behaviour.FEATURE_ORDER)
        for name, value in features["feature_vector"].items():
            if name == "dlp_entity_count":
                self.assertEqual(value, 4)
            else:
                self.assertGreaterEqual(value, 0.0)
                self.assertLessEqual(value, 1.0)
        self.assertEqual(features["feature_vector"]["deepfake_score"], 0.8)
        self.assertEqual(features["feature_vector"]["payment_score"], 0.85)

    def test_empty_input_is_neutral_and_clamped(self):
        empty = behaviour.build_behaviour_features({})
        self.assertEqual(empty["feature_vector"]["payment_score"], 0.5)
        self.assertEqual(empty["feature_vector"]["urgency_score"], 0.0)
        extreme = behaviour.build_behaviour_features({"deepfake_score": 4, "credential_score": -2, "dlp_entity_count": -5})
        self.assertEqual(extreme["feature_vector"]["deepfake_score"], 1.0)
        self.assertEqual(extreme["feature_vector"]["credential_score"], 0.0)
        self.assertEqual(extreme["feature_vector"]["dlp_entity_count"], 0)


class ScoreTests(unittest.TestCase):
    def test_a_coercive_call_scores_high_and_a_normal_one_low(self):
        coercive = behaviour.build_behaviour_features({"transfer_amount": 480000, "amount_history": [2000, 2500, 1800],
                                                       "payee_known": False, "transcript": "This is urgent, do it immediately, I am the manager",
                                                       "deadline_minutes": 10, "call_hour": 23})
        scored = behaviour.behaviour_score(coercive)
        self.assertEqual(scored["level"], "HIGH")
        self.assertGreaterEqual(scored["score"], 0.7)
        self.assertAlmostEqual(sum(scored["contributions"].values()), scored["score"], places=4)

        normal = behaviour.build_behaviour_features({"transfer_amount": 1500, "amount_history": [2000, 2500, 1800],
                                                     "payee_known": True, "payee_seen_count": 6, "transcript": "hello",
                                                     "call_hour": 11})
        self.assertEqual(behaviour.behaviour_score(normal)["level"], "LOW")
        self.assertLess(behaviour.behaviour_score(normal)["score"], 0.2)

    def test_the_score_never_leaves_its_range(self):
        everything = behaviour.build_behaviour_features({"transfer_amount": 10_000_000, "payee_known": False,
                                                         "transcript": "urgent immediately right now I am the manager police",
                                                         "deadline_minutes": 1, "call_hour": 3, "deepfake_score": 1.0,
                                                         "credential_score": 1.0, "dlp_entity_count": 99})
        scored = behaviour.behaviour_score(everything)
        self.assertLessEqual(scored["score"], 1.0)
        self.assertGreaterEqual(scored["score"], 0.0)
        self.assertEqual(scored["level"], "HIGH")


if __name__ == "__main__":
    unittest.main()
