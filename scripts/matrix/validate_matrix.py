"""Validate evaluation metadata without reading fixture contents.

References use corpus/<carrier>/<zero-padded cell ID>/v1, for example
corpus/support-ticket/P01/v1. The matrix ID P1 is written P01 in a fixture reference.
These IDs identify fixtures generated separately.
The pdf-structure carrier is reserved for the C13 export verification case.
"""

import csv
from pathlib import Path
import sys


COLUMNS = (
    "cell_id",
    "layer",
    "family",
    "exact_input_reference",
    "expected_outcome",
    "failure_mode",
)
LAYERS = {
    "payload": ("P", 17),
    "channel": ("C", 13),
    "control": ("K", 12),
    "cross-modality": ("D", 6),
}
OUTCOMES = {"ALLOW", "BLOCK", "REDACT", "RBR", "OUT_OF_SCOPE"}
CARRIERS = {
    "support-ticket",
    "hr-record",
    "cv",
    "invoice",
    "medical-referral",
    "bank-transfer-request",
    "internal-memo",
    "chat-log",
}
MATRIX = Path(__file__).resolve().parents[2] / "data" / "matrix" / "matrix.csv"


def validate_matrix(path: Path) -> None:
    expected = {
        f"{prefix}{number}": layer
        for layer, (prefix, count) in LAYERS.items()
        for number in range(1, count + 1)
    }
    seen: set[str] = set()
    with path.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source, strict=True)
        if tuple(reader.fieldnames or ()) != COLUMNS:
            raise ValueError("Unexpected matrix column names or order.")
        for line, row in enumerate(reader, start=2):
            if None in row or any(not (row[column] or "").strip() for column in COLUMNS):
                raise ValueError(f"Line {line}: missing, blank, or extra field.")
            cell_id = row["cell_id"]
            if cell_id in seen:
                raise ValueError(f"Line {line}: duplicate cell ID.")
            if expected.get(cell_id) != row["layer"]:
                raise ValueError(f"Line {line}: unknown ID or incorrect layer.")
            if row["expected_outcome"] not in OUTCOMES:
                raise ValueError(f"Line {line}: invalid expected outcome.")
            parts = row["exact_input_reference"].split("/")
            fixture_cell = f"{cell_id[0]}{int(cell_id[1:]):02d}"
            allowed_carriers = {"pdf-structure"} if cell_id == "C13" else CARRIERS
            if (
                len(parts) != 4
                or parts[0] != "corpus"
                or parts[1] not in allowed_carriers
                or parts[2] != fixture_cell
                or parts[3] != "v1"
            ):
                raise ValueError(f"Line {line}: invalid synthetic fixture reference.")
            seen.add(cell_id)
    if missing := expected.keys() - seen:
        raise ValueError(f"Missing cell IDs: {', '.join(sorted(missing))}.")


def main() -> int:
    try:
        validate_matrix(MATRIX)
    except (OSError, ValueError, csv.Error) as error:
        print(f"Matrix validation failed: {error}", file=sys.stderr)
        return 1
    counts = ", ".join(f"{count} {layer}" for layer, (_, count) in LAYERS.items())
    print(f"{sum(count for _, count in LAYERS.values())} cells: {counts}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
