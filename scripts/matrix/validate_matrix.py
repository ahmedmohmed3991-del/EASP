"""Validate the static EASP evaluation matrix without reading fixture contents."""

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
            if row["exact_input_reference"] != f"synthetic:{cell_id}":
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
