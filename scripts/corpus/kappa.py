"""Compute Cohen's kappa from two fixture-level JSONL annotation files."""

import argparse
from collections import Counter
import json
from pathlib import Path


def annotations(path: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    with path.open(encoding="utf-8") as source:
        for index, line in enumerate(source, 1):
            item = json.loads(line)
            fixture_id = item.get("fixture_id")
            label = item.get("label")
            if (
                not isinstance(fixture_id, str)
                or not fixture_id.strip()
                or fixture_id in result
                or not isinstance(label, str)
                or not label.strip()
            ):
                raise ValueError(f"Invalid annotation at line {index}.")
            result[fixture_id] = label
    return result


def cohen_kappa(a: dict[str, str], b: dict[str, str]) -> float:
    if not a or a.keys() != b.keys():
        raise ValueError("Both annotators must label the same non-empty set of fixtures.")
    count = len(a)
    left, right = Counter(a.values()), Counter(b.values())
    observed = sum(a[key] == b[key] for key in a) * count
    expected = sum(freq * right[label] for label, freq in left.items())
    denominator = count * count - expected
    if denominator == 0:
        raise ValueError("Kappa is undefined when chance agreement is one.")
    return (observed - expected) / denominator


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("left", type=Path)
    parser.add_argument("right", type=Path)
    args = parser.parse_args()
    score = cohen_kappa(annotations(args.left), annotations(args.right))
    print(f"Cohen's kappa: {score:.6f}")


if __name__ == "__main__":
    main()
