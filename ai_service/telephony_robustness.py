"""Telephony robustness evaluation for the voice verdict.

ASVspoof-style scoring over a corpus: every genuine and spoof clip is pushed through the channel
conditions a real call goes through (8 kHz mu-law companding, resampling, band limiting, additive
noise), scored, and the report gives false acceptance and false rejection rates, the equal error
rate, calibration, abstention and latency for each condition.

The harness does not invent a model. Given a corpus and the local detector it reports that detector's
numbers; with no corpus it runs a self-test on synthetic signals with a deliberately simple tilt
scorer, and the report says so in its `corpus` and `model` fields.
"""

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np

DEFAULT_SR = 16000
CONDITIONS = ("clean", "g711_ulaw", "resample_8k", "band_limited", "noise_20db", "noise_10db", "noise_5db",
              "noise_0db", "ulaw_noise_10db", "truncated")

# The same limits the runtime quality gate applies before it trusts a verdict.
MIN_DURATION_SEC = 1.2
MIN_SNR_DB = 8.0
MAX_CLIPPING_RATIO = 0.01


def mu_law_encode(x):
    x = np.clip(np.asarray(x, dtype=np.float64), -1.0, 1.0)
    return np.sign(x) * np.log1p(255.0 * np.abs(x)) / np.log1p(255.0)


def mu_law_decode(codes):
    codes = np.clip(np.asarray(codes, dtype=np.float64), -1.0, 1.0)
    return np.sign(codes) * (np.expm1(np.abs(codes) * np.log1p(255.0)) / 255.0)


def resample_to(x, sr_in, sr_out):
    x = np.asarray(x, dtype=np.float64)
    if sr_in == sr_out or len(x) == 0:
        return x.copy()
    count = max(1, int(round(len(x) * sr_out / sr_in)))
    source = np.linspace(0.0, 1.0, len(x), endpoint=False)
    target = np.linspace(0.0, 1.0, count, endpoint=False)
    return np.interp(target, source, x)


def band_limit(x, sr, low=300.0, high=3400.0):
    x = np.asarray(x, dtype=np.float64)
    if len(x) < 4:
        return x.copy()
    spectrum = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), d=1.0 / sr)
    spectrum[(freqs < low) | (freqs > high)] = 0.0
    return np.fft.irfft(spectrum, n=len(x))


def add_noise(x, snr_db, rng):
    x = np.asarray(x, dtype=np.float64)
    power = float(np.mean(x ** 2))
    if power <= 0:
        return x.copy()
    noise = rng.normal(size=len(x))
    noise *= math.sqrt(power / (10 ** (snr_db / 10.0)) / float(np.mean(noise ** 2)))
    return x + noise


def apply_condition(x, sr, condition, rng=None):
    """One channel condition. Every condition keeps the clip at `sr` so the scorer sees one format."""
    rng = rng or np.random.default_rng(0)
    x = np.asarray(x, dtype=np.float64)
    if condition == "clean":
        return x.copy(), sr
    if condition == "g711_ulaw":
        narrow = resample_to(x, sr, 8000)
        return resample_to(mu_law_decode(mu_law_encode(narrow)), 8000, sr), sr
    if condition == "resample_8k":
        return resample_to(resample_to(x, sr, 8000), 8000, sr), sr
    if condition == "band_limited":
        return band_limit(x, sr), sr
    if condition == "truncated":
        return x[:int(0.6 * sr)], sr
    if condition.startswith("noise_"):
        return add_noise(x, float(condition.split("_")[1].replace("db", "")), rng), sr
    if condition == "ulaw_noise_10db":
        narrow = resample_to(x, sr, 8000)
        companded = mu_law_decode(mu_law_encode(narrow))
        return resample_to(add_noise(companded, 10.0, rng), 8000, sr), sr
    raise ValueError(f"Unknown condition: {condition}")


def quality(x, sr):
    """Abstention policy: the clip is judged only if there is enough clean audio to judge."""
    x = np.asarray(x, dtype=np.float64)
    duration = len(x) / float(sr)
    frame = max(1, int(0.02 * sr))
    frames = [np.sqrt(float(np.mean(x[i:i + frame] ** 2))) for i in range(0, max(1, len(x) - frame + 1), frame)]
    reasons = []
    if duration < MIN_DURATION_SEC:
        reasons.append("too_short")
    if frames:
        ordered = sorted(frames)
        noise = ordered[int(0.1 * (len(ordered) - 1))]
        speech = ordered[int(0.9 * (len(ordered) - 1))]
        if noise > 0 and speech > 0 and 20 * math.log10(speech / noise) < MIN_SNR_DB:
            reasons.append("too_noisy")
    clipped = float(np.mean(np.abs(x) >= 0.99)) if len(x) else 0.0
    if clipped > MAX_CLIPPING_RATIO:
        reasons.append("distorted")
    return (len(reasons) == 0), reasons


def error_rates(scores, labels, threshold=0.5):
    """labels: 1 for spoof, 0 for genuine. scores: spoof probability."""
    tp = fp = tn = fn = 0
    for score, label in zip(scores, labels):
        spoof = score >= threshold
        if label:
            tp += 1 if spoof else 0
            fn += 0 if spoof else 1
        else:
            fp += 1 if spoof else 0
            tn += 0 if spoof else 1
    ratio = lambda a, b: (a / b) if b else None
    return {"tp": tp, "fp": fp, "tn": tn, "fn": fn,
            "false_acceptance_rate": ratio(fp, fp + tn), "false_rejection_rate": ratio(fn, fn + tp),
            "accuracy": ratio(tp + tn, tp + tn + fp + fn)}


def eer(scores, labels):
    """Equal error rate: the point where false acceptance and false rejection cross."""
    if not scores or len(set(labels)) < 2:
        return {"eer": None, "threshold": None}
    pairs = sorted(zip(scores, labels), reverse=True)
    positives = sum(1 for label in labels if label)
    negatives = len(labels) - positives
    best = None
    tp = fp = 0
    for index, (score, label) in enumerate(pairs):
        if label:
            tp += 1
        else:
            fp += 1
        last = index + 1 == len(pairs) or pairs[index + 1][0] != score
        if not last:
            continue
        frr = 1.0 - (tp / positives) if positives else 0.0
        far = fp / negatives if negatives else 0.0
        gap = abs(far - frr)
        if best is None or gap < best[0]:
            best = (gap, far, frr, score)
    if best is None:
        return {"eer": None, "threshold": None}
    return {"eer": round((best[1] + best[2]) / 2.0, 4), "threshold": round(float(best[3]), 4)}


def ece(scores, labels, bins=10):
    """Expected calibration error over equal-width confidence bins."""
    if not scores:
        return None
    buckets = [[] for _ in range(bins)]
    for score, label in zip(scores, labels):
        confidence = score if score >= 0.5 else 1.0 - score
        correct = 1.0 if (score >= 0.5) == bool(label) else 0.0
        buckets[min(bins - 1, int(confidence * bins))].append((confidence, correct))
    total = len(scores)
    return round(sum(abs(sum(c for c, _ in bucket) / len(bucket) - sum(k for _, k in bucket) / len(bucket)) * len(bucket) / total
                     for bucket in buckets if bucket), 4)


def percentile(values, q):
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * q
    low, high = int(math.floor(position)), int(math.ceil(position))
    if low == high:
        return ordered[low]
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def evaluate(rows):
    """rows: dicts with condition, label, score (or None when abstained), abstained, latency_ms."""
    report = {}
    for condition in sorted({row["condition"] for row in rows}):
        group = [row for row in rows if row["condition"] == condition]
        scored = [row for row in group if not row["abstained"] and row["score"] is not None]
        scores = [row["score"] for row in scored]
        labels = [1 if row["label"] == "spoof" else 0 for row in scored]
        latency = [row["latency_ms"] for row in group if row["latency_ms"] is not None]
        report[condition] = {
            "clips": len(group),
            "abstained": len(group) - len(scored),
            "abstention_rate": round((len(group) - len(scored)) / len(group), 4) if group else None,
            "scored": len(scored),
            **error_rates(scores, labels),
            **eer(scores, labels),
            "ece": ece(scores, labels),
            "latency_ms": {"p50": round(percentile(latency, 0.5), 2) if latency else None,
                           "p95": round(percentile(latency, 0.95), 2) if latency else None,
                           "max": round(max(latency), 2) if latency else None},
            "abstention_reasons": sorted({reason for row in group for reason in row.get("reasons", [])})
        }
    return report


def synthetic_corpus(count=16, seconds=2.0, sr=DEFAULT_SR, seed=7):
    """A self-test corpus: harmonics gated into syllables with silence between them.

    Genuine clips roll off steeply and spoof clips stay bright, which is the one difference the
    self-test scorer looks for. The gaps are what let the abstention policy see a real noise floor.
    """
    corpus = []
    rng = np.random.default_rng(seed)
    time_axis = np.arange(int(seconds * sr)) / sr
    gate = ((time_axis % 0.4) < 0.25).astype(np.float64)
    for index in range(count):
        pitch = 115 + 7 * (index % 5)
        for rolloff, label in ((1.8, "genuine"), (0.8, "spoof")):
            voice = sum(np.sin(2 * math.pi * pitch * h * time_axis) / (h ** rolloff) for h in range(1, 41))
            voice = voice / np.max(np.abs(voice)) if np.max(np.abs(voice)) else voice
            clip = 0.5 * gate * voice + 0.0008 * rng.normal(size=len(time_axis))
            corpus.append((np.clip(clip, -1, 1), label))
    return corpus


# The self-test scorer's fixed midpoint, set once from the synthetic corpus so its numbers show the
# harness working. It is not a detector and says nothing about the real model's accuracy.
TILT_MIDPOINT = 0.0053


def tilt_score(x, sr):
    """A deliberately simple self-test scorer: energy above 2 kHz over energy below 1 kHz."""
    x = np.asarray(x, dtype=np.float64)
    spectrum = np.abs(np.fft.rfft(x)) ** 2
    freqs = np.fft.rfftfreq(len(x), d=1.0 / sr)
    low = float(np.sum(spectrum[(freqs > 80) & (freqs < 1000)]))
    high = float(np.sum(spectrum[(freqs >= 2000) & (freqs < 7000)]))
    ratio = high / (low + 1e-12)
    return 1.0 / (1.0 + math.exp(-(ratio - TILT_MIDPOINT) * 1500.0))


def run(conditions=CONDITIONS, corpus=None, scorer=None, sr=DEFAULT_SR, seed=7):
    corpus = corpus if corpus is not None else synthetic_corpus(seed=seed)
    self_test = scorer is None
    scorer = scorer or tilt_score
    rows = []
    for condition in conditions:
        rng = np.random.default_rng(seed)
        for samples, label in corpus:
            transformed, rate = apply_condition(samples, sr, condition, rng)
            ok, reasons = quality(transformed, rate)
            score, latency = None, None
            if ok:
                started = time.perf_counter()
                score = float(scorer(transformed, rate))
                latency = (time.perf_counter() - started) * 1000.0
            rows.append({"condition": condition, "label": label, "score": score,
                         "abstained": not ok, "reasons": reasons, "latency_ms": latency})
    return {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "corpus": "synthetic" if corpus is None else "file",
            "model": "self-test tilt scorer" if self_test else "detector",
            "sample_rate": sr, "conditions": list(conditions), "results": evaluate(rows)}


def main():
    parser = argparse.ArgumentParser(description="Telephony robustness evaluation for the voice verdict")
    parser.add_argument("--out", default="telephony_robustness_report.json")
    parser.add_argument("--conditions", default=",".join(CONDITIONS))
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    report = run(conditions=tuple(args.conditions.split(",")), seed=args.seed)
    Path(args.out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    for condition, result in report["results"].items():
        print(f"{condition:16s} abstained {result['abstained']:2d}/{result['clips']:2d}  "
              f"FAR {result['false_acceptance_rate']}  FRR {result['false_rejection_rate']}  EER {result['eer']}  ECE {result['ece']}")
    print(f"report written to {args.out}")


if __name__ == "__main__":
    main()
