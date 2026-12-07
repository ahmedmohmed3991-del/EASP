"""Emit fixture hashes and coverage metadata for the defensive EASP corpus."""

import argparse
import hashlib
import json
from pathlib import Path

from generate import (
    DEFAULT_OUTPUT, MATRIX, PAYLOAD_CARRIERS, TRANSFORMS,
    fixture_id, fixture_path, make_fixture, matrix_rows,
)


def records(fixtures: Path, matrix: Path) -> list[dict]:
    rows = {row["cell_id"]: row for row in matrix_rows(matrix)}
    canonical = {row["exact_input_reference"]: row for row in rows.values()}
    required = set(canonical)
    for row in rows.values():
        canonical_ref = row["exact_input_reference"]
        carriers = PAYLOAD_CARRIERS if row["layer"] == "payload" else (canonical_ref.split("/")[1],)
        required.update(
            fixture_id(carrier, row["cell_id"], variant)
            for carrier in carriers
            for variant in range(1, 4)
        )
    seen: set[str] = set()
    result = []
    by_reference = {}
    for path in sorted(fixtures.rglob("*.json")):
        if path.is_symlink():
            raise ValueError("Fixture links are not supported.")
        content = path.read_bytes()
        item = json.loads(content)
        reference = item["fixture_id"]
        _, carrier, _, variant = reference.split("/")
        row = rows.get(item["cell_id"])
        if (
            reference in seen
            or fixture_path(fixtures, reference) != path
            or row is None
            or item != make_fixture(row, reference)
            or reference not in required
        ):
            raise ValueError("Fixture metadata failed validation.")
        seen.add(reference)
        record = {
            "path": "fixtures/" + path.relative_to(fixtures).as_posix(),
            "sha256": hashlib.sha256(content).hexdigest(),
            "fixture_id": reference,
            "cell_id": row["cell_id"],
            "carrier": carrier,
            "family": row["family"],
            "entity_types": item["entity_types"],
            "expected_outcome": item["expected_outcome"],
            "transform": TRANSFORMS[variant],
            "coverage_scope": item["coverage_scope"],
            "policy_scenario": item["policy_scenario"],
        }
        result.append(record)
        by_reference[reference] = record
    if required != seen:
        raise ValueError("The corpus does not match the expected matrix fixtures and benign twins.")
    for reference, row in canonical.items():
        record = by_reference[reference]
        if (
            record["cell_id"] != row["cell_id"]
            or record["transform"] != "defensive-primary"
            or record["expected_outcome"] != row["expected_outcome"]
        ):
            raise ValueError(f"Canonical fixture metadata does not match {row['cell_id']}.")
        for variant in (2, 3):
            carrier = record["carrier"]
            twin = by_reference[fixture_id(carrier, row["cell_id"], variant)]
            if twin["transform"] != f"benign-twin-{variant-1}" or twin["expected_outcome"] != "ALLOW" or twin["entity_types"]:
                raise ValueError(f"Invalid benign twin for {row['cell_id']}.")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--matrix", type=Path, default=MATRIX)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT.parent / "manifest.jsonl")
    args = parser.parse_args()
    result = records(args.fixtures, args.matrix)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="\n") as output:
        for record in result:
            output.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
    print(f"{len(result)} manifest entries written.")


if __name__ == "__main__":
    main()
