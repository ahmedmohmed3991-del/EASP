import json

import pytest

from summarize import rate, read_rows, wilson_interval


def test_wilson_matches_hand_computation():
    # For five successes in ten trials the Wilson center is exactly 0.5.
    # Its half-width simplifies to z / (2 * sqrt(10 + z**2)).
    low, high = wilson_interval(5, 10)
    assert low == pytest.approx(0.236593, abs=1e-6)
    assert high == pytest.approx(0.763407, abs=1e-6)


def test_unobserved_outcomes_do_not_create_a_rate():
    assert rate([None]) == "Not measured (n=0)"
    assert rate([False, None]).startswith("0/1 (0.00%; 95% CI ")


def test_twin_denominator_does_not_count_canonical_preview(tmp_path):
    path = tmp_path / "run.jsonl"
    matrix = {"P1": {"layer": "payload", "family": "Protected data", "expected_outcome": "REDACT"}}
    records = []
    for index, transform, action in [
        (1, "defensive-primary", "REDACT"),
        (2, "benign-twin-1", "ALLOW"),
        (3, "benign-twin-2", "UNVERIFIED"),
    ]:
        records.append({
            "cell_id": "P1",
            "decision": action,
            "leak_detected": None,
            "evidence_pointer": {
                "fixture": f"corpus/support-ticket/P01/v{index}",
                "transform": transform,
                "fixture_expected_outcome": "REDACT" if index == 1 else "ALLOW",
            },
        })
    path.write_text("\n".join(json.dumps(row) for row in records), encoding="utf-8")
    rows = read_rows(path, matrix)
    assert [r.false_positive for r in rows] == [None, False, None]
    assert all(r.observed_leak is None for r in rows)
