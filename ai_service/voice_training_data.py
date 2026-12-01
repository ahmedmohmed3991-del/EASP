"""Validate explicitly labeled, permitted voice data before any training."""
import hashlib
import json
from pathlib import Path

SPLITS = {"train", "validation", "test"}


def validate_manifest(path):
    path = Path(path).resolve()
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest.get("purpose") != "voice-training":
        raise ValueError("An explicit voice-training manifest is required")
    rows = manifest.get("samples", [])
    if not rows:
        raise ValueError("No training samples")
    seen_ids, seen_hashes, speakers, utterances = set(), set(), {}, {}
    labels = {split: set() for split in SPLITS}
    checked = []
    for row in rows:
        for field in ("id", "path", "sha256", "split", "label", "speaker_id",
                      "utterance_id", "source", "language", "label_evidence"):
            if not isinstance(row.get(field), str) or not row[field].strip():
                raise ValueError(f"Missing field: {field}")
        if row.get("training_permitted") is not True:
            raise ValueError("Training permission must be explicitly recorded")
        split = row["split"]
        if split not in SPLITS or row["label"] not in {"bonafide", "spoof"}:
            raise ValueError("Unknown split or label")
        if row["id"] in seen_ids:
            raise ValueError("Duplicate sample ID")
        seen_ids.add(row["id"])
        audio_path = (path.parent / row["path"]).resolve()
        checksum = hashlib.sha256(audio_path.read_bytes()).hexdigest()
        if checksum != row["sha256"]:
            raise ValueError("Audio checksum mismatch")
        if checksum in seen_hashes:
            raise ValueError("Duplicate audio content")
        seen_hashes.add(checksum)
        for field, seen in (("speaker_id", speakers), ("utterance_id", utterances)):
            identity = row[field]
            if identity in seen and seen[identity] != split:
                raise ValueError(f"Cross-split leakage: {field}")
            seen[identity] = split
        labels[split].add(row["label"])
        checked.append({**row, "resolved_path": audio_path})
    if any(value != {"bonafide", "spoof"} for value in labels.values()):
        raise ValueError("Each split needs both genuine and spoof examples")
    # Prevent accidental reuse of the existing demonstration benchmark for training.
    frozen = Path(__file__).resolve().parents[1] / "docs/evaluation/voice-frozen.json"
    if frozen.exists():
        demo_hashes = {r["sha256"] for r in json.loads(frozen.read_text("utf-8"))["samples"]}
        if seen_hashes & demo_hashes:
            raise ValueError("Demonstration benchmark must not become training data")
    return checked
