"""Train a separate XLS-R classification-head candidate from validated local data.

The pretrained acoustic encoder and all serving files remain unchanged.
No training is attempted without a permitted, split-disjoint manifest.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import random

from voice_training_data import validate_manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New experiment directory")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--learning-rate", type=float, default=1e-4)
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--augment", action="store_true",
                        help="Apply paired 20 dB noise or 8 kHz resampling to training examples only")
    args = parser.parse_args()
    rows = validate_manifest(args.manifest)
    if not 1 <= args.epochs <= 20 or not 0 < args.learning_rate <= .01:
        raise ValueError("Invalid training parameters")
    if args.output.exists():
        raise ValueError("Use a new experiment output directory")
    if args.validate_only:
        print(json.dumps({"validated": len(rows), "training_performed": False}))
        return
    import numpy as np
    import torch
    from safetensors.torch import save_file, load_file
    from voice_deepfake.xlsr import XLSRVoiceDetector, WINDOW, MAX_SECONDS, CHECKPOINT_SHA256
    from evaluate_voice_robustness import metrics, transform

    random.seed(42)
    np.random.seed(42)
    torch.manual_seed(42)
    detector = XLSRVoiceDetector()
    if not detector.model_loaded:
        raise RuntimeError(detector.init_error)
    model = detector.model
    for parameter in model.wav2vec2.parameters():
        parameter.requires_grad = False
    trainable = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(trainable, lr=args.learning_rate)
    # Strict audio-container decoding; do not reinterpret malformed bytes as PCM.
    from scipy.io import wavfile
    from scipy.signal import resample_poly
    import math
    audios = {}
    for row in rows:
        rate, raw = wavfile.read(row["resolved_path"])
        if raw.dtype == np.uint8:
            audio = (raw.astype(np.float32) - 128) / 128
        elif np.issubdtype(raw.dtype, np.signedinteger):
            audio = raw.astype(np.float32) / float(2 ** (raw.dtype.itemsize * 8 - 1))
        elif np.issubdtype(raw.dtype, np.floating):
            audio = raw.astype(np.float32)
        else:
            raise ValueError("Unsupported WAV sample format")
        if audio.ndim == 2:
            audio = audio.mean(axis=1)
        if rate != 16000:
            factor = math.gcd(rate, 16000)
            audio = resample_poly(audio, 16000 // factor, rate // factor).astype(np.float32)
        if (not 8000 <= len(audio) <= MAX_SECONDS * 16000
                or not np.isfinite(audio).all() or np.std(audio) < 1e-5):
            raise ValueError(f"Invalid or silent training audio: {row['id']}")
        audios[row["id"]] = audio
    args.output.mkdir(parents=True)
    report = {"created_at": datetime.now(timezone.utc).isoformat(),
              "manifest_sha256": hashlib.sha256(args.manifest.read_bytes()).hexdigest(),
              "seed": 42, "epochs": args.epochs, "learning_rate": args.learning_rate,
              "encoder_frozen": True, "serving_modified": False,
              "augmentation": "clean/noise20/telephone" if args.augment else "none",
              "base_checkpoint_sha256": CHECKPOINT_SHA256,
              "trainable_parameters": sum(p.numel() for p in trainable),
              "history": [], "complete": False,
              "limitations": "Candidate only; no claim of universal, Arabic, or unseen-generator accuracy."}

    def evaluate(split):
        model.eval()
        results = []
        for row in rows:
            if row["split"] != split:
                continue
            result = detector.analyze_audio(audios[row["id"]])
            if not result.get("success"):
                raise RuntimeError(f"Evaluation failed: {row['id']}")
            results.append({"id": row["id"], "label": row["label"], "success": True,
                            "score": result["spoof_score"]})
        return {"metrics": metrics(results), "rows": results}

    report["baseline_validation"] = evaluate("validation")
    # Test set is not used for early stopping or candidate selection.
    train_rows = [r for r in rows if r["split"] == "train"]
    counts = {label: sum(r["label"] == label for r in train_rows) for label in ("bonafide", "spoof")}
    weights = torch.tensor([len(train_rows) / (2 * counts[label]) for label in ("bonafide", "spoof")])
    best = float("inf")
    for epoch in range(args.epochs):
        random.shuffle(train_rows)
        loss_sum = 0.
        model.train()
        model.wav2vec2.eval()
        for row in train_rows:
            audio = audios[row["id"]]
            if len(audio) > WINDOW:
                offset = random.randint(0, len(audio) - WINDOW)
                audio = audio[offset:offset + WINDOW]
            if args.augment:
                audio = transform(audio, random.choice(["clean", "noise20", "telephone"]),
                                  random.randrange(2**32))
            inputs = detector.extractor(audio, sampling_rate=16000, return_tensors="pt")
            optimizer.zero_grad(set_to_none=True)
            logits = model(**inputs).logits
            loss = torch.nn.functional.cross_entropy(logits, torch.tensor([int(row["label"] == "spoof")]),
                                                     weight=weights, reduction="sum")
            if not torch.isfinite(loss):
                raise RuntimeError("Nonfinite training loss")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(trainable, 1.)
            optimizer.step()
            loss_sum += float(loss.detach())
        validation = evaluate("validation")
        scores = validation["metrics"]
        balanced_error = (scores["false_positive_rate"] + scores["miss_rate"]) / 2
        report["history"].append({"epoch": epoch + 1, "loss": loss_sum / len(train_rows),
                                  "validation": scores, "balanced_error": balanced_error})
        if balanced_error < best:
            best = balanced_error
            report["selected_epoch"] = epoch + 1
            head = {k: v.detach().cpu().contiguous() for k, v in model.state_dict().items()
                    if k.startswith(("projector.", "classifier."))}
            save_file(head, str(args.output / "candidate-head.safetensors"))
        (args.output / "report.json").write_text(json.dumps(report, indent=2), "utf-8")
        print(json.dumps(report["history"][-1]), flush=True)
    model.load_state_dict(load_file(str(args.output / "candidate-head.safetensors")), strict=False)
    report["candidate_test"] = evaluate("test")
    # Restore the original head in this offline process for a paired baseline test.
    from safetensors import safe_open
    original_path = Path(__file__).parent / "models/wav2vec2_large_xlsr/model.safetensors"
    with safe_open(str(original_path), framework="pt", device="cpu") as source:
        original = {k: source.get_tensor(k) for k in source.keys()
                    if k.startswith(("projector.", "classifier."))}
    model.load_state_dict(original, strict=False)
    report["baseline_test"] = evaluate("test")
    report["complete"] = True
    report["candidate_sha256"] = hashlib.sha256((args.output / "candidate-head.safetensors").read_bytes()).hexdigest()
    (args.output / "report.json").write_text(json.dumps(report, indent=2), "utf-8")


if __name__ == "__main__":
    main()
