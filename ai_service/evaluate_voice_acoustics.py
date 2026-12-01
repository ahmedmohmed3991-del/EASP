"""Measure acoustic heuristics alone and alongside saved XLS-R predictions."""
import argparse
import hashlib
import json
from pathlib import Path

from audio.processor import AudioProcessor
from evaluate_voice_robustness import ROOT, metrics
from voice_deepfake.speaker_profiler import SpeakerFrequencyProfiler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--neural-report", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    neural = json.loads(args.neural_report.read_text("utf-8"))
    manifest_path = ROOT / "docs/evaluation/voice-frozen.json"
    if hashlib.sha256(manifest_path.read_bytes()).hexdigest() != neural["manifest_sha256"]:
        raise ValueError("Mismatched benchmark identity")
    manifest = json.loads(manifest_path.read_text("utf-8"))
    scores = {r["id"]: r for r in neural["rows"] if r["model"] == "xlsr" and r["condition"] == "clean"}
    if len(scores) != len(manifest["samples"]) or not all(r["success"] for r in scores.values()):
        raise ValueError("Complete successful clean XLS-R results required")
    rows = {"acoustic_only": [], "acoustic_with_xlsr": []}
    profiler, processor = SpeakerFrequencyProfiler(), AudioProcessor()
    for index, case in enumerate(manifest["samples"]):
        payload = (ROOT / case["path"]).read_bytes()
        if hashlib.sha256(payload).hexdigest() != case["sha256"]:
            raise ValueError("Changed audio fixture")
        audio = processor.trim_silence(processor.load_wav_bytes(payload))
        for mode, score in (("acoustic_only", None), ("acoustic_with_xlsr", scores[case["id"]]["score"])):
            result = profiler.classify_voice(audio, rawnet2_spoof_score=score)
            rows[mode].append({"id": case["id"], "label": case["label"],
                               "success": result["success"], "score": result["ai_risk_score"]})
        if (index + 1) % 10 == 0:
            print(f"Acoustic comparison {index + 1}/{len(scores)}", flush=True)
    report = {"threshold": .45, "scope": "Clean demonstration clips only; no speaker-identity validation.",
              "manifest_sha256": neural["manifest_sha256"],
              "module_sha256": hashlib.sha256((ROOT / "ai_service/voice_deepfake/speaker_profiler.py").read_bytes()).hexdigest(),
              "summary": {mode: metrics([{**r, "score": int(r["score"] >= .45)} for r in values])
                          for mode, values in rows.items()}, "rows": rows}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2), "utf-8")
    print(json.dumps(report["summary"]), flush=True)


if __name__ == "__main__":
    main()
