"""Offline authored regression set. No voice imports, downloads or live services."""
import argparse
import hashlib
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "backend/src/data/evaluation/egypt-credentials-v1.json"


def run():
    # Reproducible regex-only scope; this deliberately does not evaluate Arabic NER.
    os.environ.pop("ARABIC_NER_PATH", None)
    from evaluate_dlp import evaluate

    raw = FIXTURES.read_bytes()
    result = evaluate(json.loads(raw))
    result.update(
        dataset="egypt-credentials-v1",
        datasetSha256=hashlib.sha256(raw).hexdigest(),
        detectorSha256=hashlib.sha256((ROOT / "ai_service/dlp/recognizers.py").read_bytes()).hexdigest(),
        profile="regex-only",
        limits="24 authored synthetic regression cases; development set, not independent Egyptian accuracy. No voice, OCR, NER or model delivery measured.",
    )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = run()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: result[key] for key in ("samples", "true_positives", "false_positives", "missed_entities", "profile")}))
