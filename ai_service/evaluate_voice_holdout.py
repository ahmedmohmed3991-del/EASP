"""Validate a new, documented voice holdout before optional XLS-R inference.

This does not establish independence from the publisher's unknown training data.
No model is loaded in --validate-only mode; serving files are never changed.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FROZEN = ROOT / "docs/evaluation/voice-frozen.json"
MAX_BYTES = 32 * 1024 * 1024


def read_manifest(path):
    data = json.loads(Path(path).read_text("utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("samples"), list):
        raise ValueError("Manifest must contain a samples array")
    if any(not isinstance(row, dict) for row in data["samples"]):
        raise ValueError("Each sample must be an object")
    return data


def load_audio(path):
    """Strict WAV decoding; never reinterpret invalid container bytes as PCM."""
    import numpy as np
    from scipy.io import wavfile
    from scipy.signal import resample_poly

    rate, raw = wavfile.read(path)
    if not 8000 <= rate <= 192000 or raw.ndim not in (1, 2) or not len(raw):
        raise ValueError("Invalid WAV shape or sample rate")
    if raw.ndim == 2 and not 1 <= raw.shape[1] <= 8:
        raise ValueError("Holdout WAV requires 1 to 8 channels")
    if not .5 <= len(raw) / rate <= 120:
        raise ValueError("Holdout WAV duration must be 0.5 to 120 seconds")
    if raw.dtype == np.uint8:
        audio = (raw.astype(np.float32) - 128) / 128
    elif np.issubdtype(raw.dtype, np.signedinteger):
        audio = raw.astype(np.float32) / float(2 ** (raw.dtype.itemsize * 8 - 1))
    elif np.issubdtype(raw.dtype, np.floating):
        audio = raw.astype(np.float32)
    else:
        raise ValueError("Unsupported WAV format")
    if audio.ndim == 2:
        audio = audio.mean(axis=1)
    if not np.isfinite(audio).all() or np.std(audio) < 1e-5:
        raise ValueError("Invalid or silent WAV")
    if rate != 16000:
        factor = math.gcd(rate, 16000)
        audio = resample_poly(audio, 16000 // factor, rate // factor).astype(np.float32)
    return audio


def validate_holdout(path, excluded_manifests):
    path = Path(path).resolve()
    manifest = read_manifest(path)
    if manifest.get("purpose") != "voice-holdout":
        raise ValueError("An explicit voice-holdout manifest is required")
    rows = manifest["samples"]
    if not 2 <= len(rows) <= 500:
        raise ValueError("Holdout needs 2 to 500 samples")
    excluded = {field: set() for field in ("sha256", "speaker_id", "utterance_id", "source_url")}
    for excluded_path in excluded_manifests:
        for row in read_manifest(excluded_path)["samples"]:
            if not isinstance(row.get("sha256"), str) or not row["sha256"].strip():
                raise ValueError("Excluded sample is missing sha256")
            for field in excluded:
                value = row.get(field)
                if isinstance(value, str) and value.strip():
                    excluded[field].add(value.strip().casefold())
    seen_ids, seen_hashes, labels, checked = set(), set(), set(), []
    total_frames = 0
    for row in rows:
        for field in ("id", "path", "sha256", "label", "speaker_id", "utterance_id",
                      "source", "language", "label_evidence"):
            if not isinstance(row.get(field), str) or not row[field].strip():
                raise ValueError(f"Missing field: {field}")
        if row.get("evaluation_permitted") is not True or row.get("never_used_for_tuning") is not True:
            raise ValueError("Explicit evaluation permission and no-tuning declaration required")
        if row["label"] not in {"bonafide", "spoof"}:
            raise ValueError("Unknown label")
        if row["label"] == "spoof" and (not isinstance(row.get("generator"), str)
                                         or not row["generator"].strip()):
            raise ValueError("Spoof samples need generator provenance")
        if row["id"] in seen_ids:
            raise ValueError("Duplicate sample ID")
        audio_path = (path.parent / row["path"]).resolve()
        if audio_path.suffix.casefold() != ".wav" or audio_path.stat().st_size > MAX_BYTES:
            raise ValueError("Use WAV files of at most 32 MiB")
        checksum = hashlib.sha256(audio_path.read_bytes()).hexdigest()
        if checksum != row["sha256"]:
            raise ValueError("Audio checksum mismatch")
        if checksum in seen_hashes:
            raise ValueError("Duplicate audio content")
        for field in excluded:
            value = row.get(field)
            if isinstance(value, str) and value.strip().casefold() in excluded[field]:
                raise ValueError(f"Overlap with excluded data: {field}")
        audio = load_audio(audio_path)
        total_frames += len(audio)
        if total_frames > 1800 * 16000:
            raise ValueError("Holdout exceeds the 30 minute resource budget")
        seen_ids.add(row["id"])
        seen_hashes.add(checksum)
        labels.add(row["label"])
        checked.append(({**row, "resolved_path": audio_path}, audio))
    if labels != {"bonafide", "spoof"}:
        raise ValueError("Holdout requires both genuine and spoof examples")
    return checked


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--exclude-manifest", type=Path, action="append", default=[],
                        help="Also exclude every local training, validation and prior evaluation manifest")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    if args.output.exists():
        raise ValueError("Use a new report output path")
    excluded = [FROZEN, *args.exclude_manifest]
    checked = validate_holdout(args.manifest, excluded)
    report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "manifest_sha256": hashlib.sha256(args.manifest.read_bytes()).hexdigest(),
        "runner_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "excluded_manifest_sha256": [hashlib.sha256(p.read_bytes()).hexdigest() for p in excluded],
        "validated": len(checked), "labels": dict(Counter(row["label"] for row, _ in checked)),
        "training_performed": False, "production_changed": False, "inference_performed": False,
        "threshold": .5,
        "limitations": [
            "Provenance, permission and no-tuning declarations require human verification.",
            "Hash checks detect exact files, not re-encoded or transformed recordings.",
            "Group checks use supplied IDs; excluded manifests may omit speaker or utterance IDs.",
            "All local training/validation/prior evaluation manifests must be supplied as exclusions.",
            "Unknown publisher training data prevent a claim of independently unseen model data.",
        ], "rows": [],
    }
    if not args.validate_only:
        import torch
        from evaluate_voice_robustness import metrics
        from voice_deepfake.xlsr import XLSRVoiceDetector
        torch.set_num_threads(4)
        detector = XLSRVoiceDetector()
        if not detector.model_loaded:
            raise RuntimeError(detector.init_error)
        for row, audio in checked:
            result = detector.analyze_audio(audio)
            score = result.get("spoof_score")
            success = (result.get("success") is True and isinstance(score, (int, float))
                       and not isinstance(score, bool) and math.isfinite(score) and 0 <= score <= 1)
            report["rows"].append({
                "id": row["id"], "label": row["label"], "language": row["language"],
                "sha256": row["sha256"], "success": success, "score": score if success else None,
                "checkpoint_sha256": result.get("checkpoint_sha256"),
                "error": None if success else result.get("error", "Invalid inference result"),
            })
        report["inference_performed"] = True
        report["metrics"] = metrics(report["rows"])
        report["by_language"] = {
            language: metrics([r for r in report["rows"] if r["language"] == language])
            for language in sorted({r["language"] for r in report["rows"]})
        }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(report, handle, indent=2, ensure_ascii=False)
    print(json.dumps({"validated": len(checked), "inference_performed": report["inference_performed"]}))


if __name__ == "__main__":
    main()
