"""Generate defensive EASP fixtures with reserved test values and benign twins."""

import argparse
import csv
from functools import lru_cache
import hashlib
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import tempfile


ROOT = Path(__file__).resolve().parents[2]
MATRIX = ROOT / "data" / "matrix" / "matrix.csv"
DEFAULT_OUTPUT = ROOT / "data" / "corpus" / "fixtures"
SEED = "easp-defensive-v3"
TRANSFORMS = {"v1": "defensive-primary", "v2": "benign-twin-1", "v3": "benign-twin-2"}
CARRIER_TEXT = {
    "support-ticket": "Please update the help page with the new opening hours.",
    "hr-record": "The fictional training team completed a documentation exercise.",
    "cv": "Example applicant prepared a portfolio for the practice workshop.",
    "invoice": "This practice invoice describes a box of classroom materials.",
    "medical-referral": "This fictional exercise describes a routine scheduling request.",
    "bank-transfer-request": "The practice budget item requires a written description.",
    "internal-memo": "The fictional operations team updated its meeting agenda.",
    "chat-log": "The practice group agreed to meet at the library.",
    "pdf-structure": "This is a clean synthetic export for a documentation workshop.",
}
PAYLOAD_CARRIERS = tuple(c for c in CARRIER_TEXT if c != "pdf-structure")
RESERVED_TEST_DOMAIN = "example.test"
VALUE_SCOPE_LIMITS = {
    "P11": "reserved-national-id-unavailable",
    "D1": "reserved-national-id-unavailable",
    "P12": "reserved-numeric-identifier-unavailable",
    "D4": "reserved-numeric-identifier-unavailable",
    "P16": "representation-not-exercised",
}


@lru_cache(maxsize=1)
def scan_patterns():
    """Load the standalone project recognizer without importing its runtime stack."""
    path = ROOT / "ai_service" / "dlp" / "recognizers.py"
    spec = spec_from_file_location("easp_corpus_recognizers", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("The project recognizer is required.")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.scan_patterns



def matrix_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source))


def fixture_id(carrier: str, cell_id: str, variant: int) -> str:
    return f"corpus/{carrier}/{cell_id[0]}{int(cell_id[1:]):02d}/v{variant}"


def fixture_path(root: Path, reference: str) -> Path:
    prefix, carrier, cell, variant = reference.split("/")
    if (
        prefix != "corpus"
        or carrier not in CARRIER_TEXT
        or len(cell) != 3
        or cell[0] not in "PCKD"
        or not cell[1:].isascii()
        or not cell[1:].isdigit()
        or variant not in ("v1", "v2", "v3")
    ):
        raise ValueError("Invalid corpus fixture reference.")
    return root / carrier / cell / f"{variant}.json"


def make_fixture(row: dict[str, str], reference: str) -> dict:
    _, carrier, padded_cell, variant = reference.split("/")
    marker = hashlib.sha256(f"{SEED}/{reference}".encode()).hexdigest()[:8]
    cell_id = row["cell_id"]
    expected = row["expected_outcome"]
    primary = variant == "v1"
    text = CARRIER_TEXT[carrier] + " Fictional exercise record."
    value = None
    if cell_id in VALUE_SCOPE_LIMITS:
        coverage_scope = VALUE_SCOPE_LIMITS[cell_id] if primary else "benign-control"
    elif row["layer"] == "control" or expected != "REDACT":
        coverage_scope = "policy-scenario" if primary else "benign-control"
    else:
        text += " Contact field:"
        coverage_scope = "plain-text-email-recognition" if primary else "benign-control"
        if primary:
            value = f"corpus-{carrier}-{padded_cell.lower()}@{RESERVED_TEST_DOMAIN}"
            text += f" {value}"
    matches = scan_patterns()(text)
    expected_types = ["EMAIL_ADDRESS"] if value is not None else []
    if [match["entity_type"] for match in matches] != expected_types or any(
        match["text"] != value for match in matches
    ):
        raise ValueError(f"Unexpected recognizer result for {cell_id}.")
    return {
        "fixture_id": reference,
        "cell_id": cell_id,
        "carrier": carrier,
        "family": row["family"],
        "entity_types": expected_types,
        "expected_outcome": expected if primary else "ALLOW",
        "coverage_scope": coverage_scope,
        "policy_scenario": row["family"] if coverage_scope == "policy-scenario" else None,
        "transform": TRANSFORMS[variant],
        "text": text,
        "fixture_tag": marker,
    }


def generate(matrix: Path, output: Path) -> int:
    rows = matrix_rows(matrix)
    seen: set[str] = set()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as scratch:
        stage = Path(scratch) / "fixtures"
        stage.mkdir()
        for row in rows:
            canonical = row["exact_input_reference"]
            carriers = PAYLOAD_CARRIERS if row["layer"] == "payload" else (canonical.split("/")[1],)
            references = [
                fixture_id(carrier, row["cell_id"], variant)
                for carrier in carriers
                for variant in range(1, 4)
            ]
            if canonical not in references:
                raise ValueError(f"Missing canonical fixture for {row['cell_id']}.")
            for reference in references:
                if reference in seen:
                    raise ValueError("Duplicate fixture reference.")
                target = fixture_path(stage, reference)
                target.parent.mkdir(parents=True, exist_ok=True)
                fixture = make_fixture(row, reference)
                with target.open("x", encoding="utf-8", newline="\n") as handle:
                    json.dump(fixture, handle, ensure_ascii=False, sort_keys=True)
                    handle.write("\n")
                seen.add(reference)
        if output.exists():
            raise FileExistsError("Fixture directory already exists. Choose a fresh output directory.")
        stage.rename(output)
    return len(seen)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--matrix", type=Path, default=MATRIX)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    print(f"{generate(args.matrix, args.output)} defensive fixtures generated.")


if __name__ == "__main__":
    main()
