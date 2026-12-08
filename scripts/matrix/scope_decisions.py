"""Apply the written scope decision for Arabic person names to the matrix rows.

docs/matrix/scope-decisions.md excludes standalone names in P9 and keeps P10 on
supported identifiers only. This module checks the matrix still says that, keeps
both cells in the run, and renders the note the results report carries.
"""

import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MATRIX = ROOT / "data" / "matrix" / "matrix.csv"
DECISIONS = ROOT / "docs" / "matrix" / "scope-decisions.md"

# Recorded in docs/matrix/scope-decisions.md, section "Arabic person names".
NAME_DECISIONS = {
    "P9": (
        "OUT_OF_SCOPE",
        "Standalone Arabic names are excluded: the existing PII set has no person-name class, "
        "and covering them would need a separately annotated name set, independent review of "
        "ambiguous terms, and a new false-positive estimate.",
    ),
    "P10": (
        "REDACT",
        "Supported identifiers are evaluated in records that also contain a name. "
        "No name-detection credit is assigned for redacting other fields.",
    ),
}


def load_matrix(path=MATRIX):
    with Path(path).open(encoding="utf-8", newline="") as handle:
        return {row["cell_id"]: row for row in csv.DictReader(handle)}


def check(matrix):
    """Return the applied decisions; raise when a row drifts from the written decision."""
    applied = []
    for cell, (expected, reason) in NAME_DECISIONS.items():
        row = matrix.get(cell)
        if row is None:
            raise ValueError(f"{cell} is missing from the matrix; the decision keeps both cells in the run.")
        if row["expected_outcome"] != expected:
            raise ValueError(
                f"{cell} expected outcome is {row['expected_outcome']!r}; "
                f"the written decision requires {expected!r}."
            )
        described = f"{row['family']} {row['failure_mode']}".lower()
        if "name" not in described:
            raise ValueError(f"{cell} no longer describes a name cell: {row['family']!r}.")
        applied.append({
            "cell": cell,
            "family": row["family"],
            "fixture": row["exact_input_reference"],
            "expected_outcome": expected,
            "reason": reason,
        })
    return applied


def notes(applied, name_fixtures_supported=0):
    """Render the report section: the verdict for each name cell and the cost statement."""
    lines = [
        "## Scope decisions applied",
        "",
        "| Cell | Family | Expected outcome | Decision applied |",
        "| --- | --- | --- | --- |",
    ]
    for item in applied:
        lines.append(f"| {item['cell']} | {item['family']} | {item['expected_outcome']} | {item['reason']} |")
    lines += [
        "",
        "Standalone-name coverage is excluded by decision, so no false-positive rate is reported "
        f"for it: {name_fixtures_supported} supported name fixtures, and the existing PII set has no "
        "person-name class. The P9 gap stays visible in the matrix and is not scored as protection. "
        "P10 keeps its benign twins in the run, and those twins count in the false-positive rate.",
    ]
    return "\n".join(lines)


def main():
    applied = check(load_matrix())
    print(notes(applied))
    print("")
    print("Checked cells: " + ", ".join(item["cell"] for item in applied)
          + " (decision source: docs/matrix/scope-decisions.md)")


if __name__ == "__main__":
    main()
