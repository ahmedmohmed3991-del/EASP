"""Offline paired voice evaluation; never trains or modifies serving models."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import time

import numpy as np
from scipy.signal import butter, sosfilt, resample_poly

ROOT = Path(__file__).resolve().parents[1]


def transform(audio, condition, seed):
    audio = np.asarray(audio, dtype=np.float32)
    if condition == "clean":
        return audio.copy()
    if condition == "telephone":
        return resample_poly(resample_poly(audio, 1, 2), 2, 1)[:len(audio)].astype(np.float32)
    rng = np.random.default_rng(seed)
    noise = rng.normal(size=len(audio))
    noise *= np.sqrt(np.mean(audio ** 2) / (100 * np.mean(noise ** 2)))
    noisy = audio + noise  # deterministic white noise at 20 dB SNR
    if condition == "noise20":
        return noisy.astype(np.float32)
    if condition == "noise20_bandpass":
        return sosfilt(butter(4, [80, 7500], fs=16000, btype="bandpass", output="sos"), noisy).astype(np.float32)
    raise ValueError("Unknown condition")


def metrics(rows):
    totals = Counter()
    for row in rows:
        if not row["success"]:
            totals["errors"] += 1
            continue
        actual = row["label"] == "spoof"
        predicted = row["score"] >= .5
        totals["tp" if actual and predicted else "fn" if actual else "fp" if predicted else "tn"] += 1
    def ratio(a, b):
        return a / b if b else None
    tp, tn, fp, fn = (totals[k] for k in ("tp", "tn", "fp", "fn"))
    return {**{k: totals[k] for k in ("tp", "tn", "fp", "fn", "errors")},
            "accuracy_on_success": ratio(tp + tn, tp + tn + fp + fn),
            "false_positive_rate": ratio(fp, fp + tn),
            "miss_rate": ratio(fn, fn + tp), "total": len(rows)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", nargs="+", choices=["xlsr", "rawnet2"], default=["xlsr", "rawnet2"])
    parser.add_argument("--conditions", nargs="+", choices=["clean", "noise20", "noise20_bandpass", "telephone"],
                        default=["clean", "noise20", "noise20_bandpass", "telephone"])
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    from audio.processor import AudioProcessor
    import torch
    torch.set_num_threads(4)
    manifest_path = ROOT / "docs/evaluation/voice-frozen.json"
    manifest = json.loads(manifest_path.read_text("utf-8"))
    cases = manifest["samples"]
    # Validate every input before loading a model or starting inference.
    audios = []
    for case in cases:
        payload = (ROOT / case["path"]).read_bytes()
        if hashlib.sha256(payload).hexdigest() != case["sha256"]:
            raise ValueError(f"Fixture identity mismatch: {case['id']}")
        if case["label"] not in {"bonafide", "spoof"}:
            raise ValueError("Unknown ground truth")
        audios.append(AudioProcessor().load_wav_bytes(payload))
    report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "manifest_sha256": hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
        "runner_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "threshold": .5, "training_performed": False, "production_changed": False,
        "limitations": manifest["limitations"] + [
            "Conditions are paired perturbations, not independent new recordings.",
            "Telephone means an 8 kHz resampling simulation, not a real codec or call.",
            "Bandpass is a basic filter experiment, not source separation.",
            "No threshold selection on these demonstration samples."],
        "rows": [], "summary": {},
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    def save():
        for name in args.models:
            for condition in args.conditions:
                rows = [r for r in report["rows"] if r["model"] == name and r["condition"] == condition]
                if rows:
                    report["summary"][f"{name}/{condition}"] = metrics(rows)
        report["completed"] = len(report["rows"]) == len(cases) * len(args.models) * len(args.conditions)
        args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    for name in args.models:
        if name == "xlsr":
            from voice_deepfake.xlsr import XLSRVoiceDetector
            detector = XLSRVoiceDetector()
        else:
            from voice_deepfake.detector import RawNet2VoiceDetector
            detector = RawNet2VoiceDetector()
        if not detector.model_loaded:
            raise RuntimeError(f"{name} failed to load: {detector.init_error}")
        for condition in args.conditions:
            for index, (case, audio) in enumerate(zip(cases, audios)):
                started = time.perf_counter()
                result = detector.analyze_audio(transform(audio, condition, index))
                score = result.get("spoof_score")
                success = (result.get("success") is True and isinstance(score, (float, int))
                           and math.isfinite(score) and 0 <= score <= 1)
                report["rows"].append({
                    "id": case["id"], "group": case["utterance_group"], "attack": case["attack"],
                    "label": case["label"], "model": name, "condition": condition,
                    "success": success, "score": score if success else None,
                    "error": result.get("error") if not success else None,
                    "checkpoint_sha256": result.get("checkpoint_sha256"),
                    "window_scores": result.get("window_scores"),
                    "elapsed_ms": round((time.perf_counter() - started) * 1000, 1),
                })
                if (index + 1) % 10 == 0:
                    save()
                    print(f"{name}/{condition}: {index + 1}/{len(cases)}", flush=True)
            save()
            print(json.dumps({f"{name}/{condition}": report["summary"][f"{name}/{condition}"]}), flush=True)
        del detector
    save()


if __name__ == "__main__":
    main()
