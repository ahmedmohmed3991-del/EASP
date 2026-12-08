"""Summarize observed EASP outcomes without including fixture content."""

import argparse
import csv
import json
from collections import defaultdict
from dataclasses import dataclass
from math import sqrt
from pathlib import Path
import re


MATRIX = Path(__file__).resolve().parents[2] / "data" / "matrix" / "matrix.csv"
BENIGN_TWINS = {"benign-twin-1", "benign-twin-2"}
MEASURED_DECISIONS = {"ALLOW", "BLOCK", "REDACT", "RBR"}
PROTECTED_DECISIONS = {"BLOCK", "REDACT", "RBR"}
Z_95 = 1.959963984540054


@dataclass(frozen=True)
class Observation:
    cell: str
    layer: str
    family: str
    fixture: str
    false_positive: bool | None
    observed_leak: bool | None


def wilson_interval(events: int, total: int) -> tuple[float, float]:
    if not 0 <= events <= total or total == 0:
        raise ValueError("Use a positive total and an event count within it.")
    p = events / total
    z2 = Z_95 * Z_95
    denominator = 1 + z2 / total
    center = (p + z2 / (2 * total)) / denominator
    margin = Z_95 * sqrt(p * (1 - p) / total + z2 / (4 * total * total)) / denominator
    return max(0.0, center - margin), min(1.0, center + margin)


def read_rows(path: Path, matrix: dict[str, dict]) -> list[Observation]:
    seen: set[str] = set()
    rows = []
    with path.open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, start=1):
            record = json.loads(line)
            cell = record.get("cell_id")
            if cell not in matrix:
                raise ValueError(f"Unknown matrix cell on line {number}.")
            spec = matrix[cell]
            evidence = record.get("evidence_pointer")
            if not isinstance(evidence, dict):
                evidence = {}
            fixture = evidence.get("fixture")
            transform = evidence.get("transform")
            decision = record.get("decision")
            if not isinstance(fixture, str) or not re.fullmatch(r"corpus/[a-z-]+/[PCKD]\d{2}/v[123]", fixture):
                raise ValueError(f"Missing or malformed fixture ID on line {number}.")
            padded = f"{cell[0]}{int(cell[1:]):02d}"
            _, _, fixture_cell, variant = fixture.split("/")
            if fixture_cell != padded or fixture in seen:
                raise ValueError(f"Duplicate or mismatched fixture on line {number}.")
            if variant in {"v2", "v3"} and transform != f"benign-twin-{int(variant[1]) - 1}":
                raise ValueError(f"Twin metadata does not match its fixture on line {number}.")
            if transform in BENIGN_TWINS and variant == "v1":
                raise ValueError(f"Canonical fixture cannot be counted as a twin on line {number}.")
            seen.add(fixture)
            false_positive = None
            if transform in BENIGN_TWINS and decision in MEASURED_DECISIONS:
                if evidence.get("fixture_expected_outcome") != "ALLOW":
                    raise ValueError(f"Expected ALLOW for the benign twin on line {number}.")
                false_positive = decision != "ALLOW"
            result = record.get("leak_detected")
            observed_leak = (
                result if isinstance(result, bool)
                and transform == "defensive-primary"
                and spec["expected_outcome"] in PROTECTED_DECISIONS
                and decision in MEASURED_DECISIONS
                else None
            )
            rows.append(Observation(cell, spec["layer"], spec["family"], fixture, false_positive, observed_leak))
    if not rows:
        raise ValueError("The run has no fixture observations.")
    return rows


def rate(values) -> str:
    observations = [value for value in values if value is not None]
    total = len(observations)
    if total == 0:
        return "Not measured (n=0)"
    events = sum(observations)
    low, high = wilson_interval(events, total)
    return f"{events}/{total} ({events/total:.2%}; 95% CI {low:.2%}–{high:.2%})"


def report(rows: list[Observation]) -> str:
    columns = [
        "| Group | Fixtures recorded | Observed leak rate | Benign-twin false positives |",
        "| --- | ---: | --- | --- |",
    ]
    groups = {"Overall": rows}
    for attribute in ("cell", "layer", "family"):
        values = defaultdict(list)
        for row in rows:
            values[getattr(row, attribute)].append(row)
        for label in sorted(values):
            groups[f"{attribute.title()} {label}"] = values[label]
    for label, group in groups.items():
        columns.append(
            f"| {label} | {len(group)} | {rate(r.observed_leak for r in group)}"
            f" | {rate(r.false_positive for r in group)} |"
        )
    return "\n".join(columns)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path, nargs="?")
    parser.add_argument("--matrix", type=Path, default=MATRIX)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    with args.matrix.open(encoding="utf-8", newline="") as handle:
        matrix = {row["cell_id"]: row for row in csv.DictReader(handle)}
    before = read_rows(args.before, matrix)
    if args.after is None:
        body = "## Run\n\n" + report(before)
    else:
        after = read_rows(args.after, matrix)
        common = len({r.fixture for r in before} & {r.fixture for r in after})
        body = f"## Before\n\n{report(before)}\n\n## After\n\n{report(after)}\n\nShared fixture IDs: {common}."
    body += (
        "\n\nIntervals describe these recorded runs. Repeated or related fixtures, role differences, "
        "and other deployment conditions can limit interpretation. Unknown observations do not enter rate denominators.\n"
    )
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            output.write(body)
    else:
        print(body, end="")


if __name__ == "__main__":
    main()
