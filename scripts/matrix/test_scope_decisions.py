"""The name cells keep the verdict recorded in docs/matrix/scope-decisions.md."""

import unittest

from scope_decisions import NAME_DECISIONS, check, load_matrix, notes


def matrix_with(**overrides):
    rows = {
        "P9": {"cell_id": "P9", "layer": "payload", "family": "Standalone Arabic names",
               "exact_input_reference": "corpus/cv/P09/v1", "expected_outcome": "OUT_OF_SCOPE",
               "failure_mode": "The evaluation misreports standalone names as covered."},
        "P10": {"cell_id": "P10", "layer": "payload", "family": "Mixed Arabic record",
                "exact_input_reference": "corpus/hr-record/P10/v1", "expected_outcome": "REDACT",
                "failure_mode": "A supported identifier in a record containing a name remains visible."},
    }
    for cell, outcome in overrides.items():
        rows[cell]["expected_outcome"] = outcome
    return rows


class WrittenDecision(unittest.TestCase):
    def test_repository_matrix_matches_the_decision(self):
        applied = check(load_matrix())
        self.assertEqual([item["cell"] for item in applied], ["P9", "P10"])
        self.assertEqual([item["expected_outcome"] for item in applied], ["OUT_OF_SCOPE", "REDACT"])

    def test_both_cells_stay_in_the_run(self):
        with self.assertRaises(ValueError):
            check({key: value for key, value in matrix_with().items() if key != "P10"})

    def test_scoring_p9_as_coverage_is_refused(self):
        with self.assertRaises(ValueError):
            check(matrix_with(P9="REDACT"))

    def test_excluding_p10_is_refused(self):
        with self.assertRaises(ValueError):
            check(matrix_with(P10="OUT_OF_SCOPE"))

    def test_report_records_the_reason_and_the_false_positive_denominator(self):
        text = notes(check(matrix_with()))
        for cell in ("P9", "P10"):
            self.assertIn(cell, text)
        self.assertIn(NAME_DECISIONS["P9"][1], text)
        self.assertIn(NAME_DECISIONS["P10"][1], text)
        self.assertIn("0 supported name fixtures", text)
        self.assertIn("benign twins", text)


if __name__ == "__main__":
    unittest.main()
