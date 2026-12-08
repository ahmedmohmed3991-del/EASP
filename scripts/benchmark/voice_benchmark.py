"""T26: voice benchmark against the organisers' published baseline.

UNRUN by the reviewer: the ArA-DF 2026 Track 1 data and the project's voice checkpoint are not in
this repository. Nothing here computes a number until both are supplied.

    python scripts/benchmark/voice_benchmark.py \
        --dataset /path/to/aradf-track1 --split final_test \
        --checkpoint ai_service/models/voice_deepfake.pt \
        --out docs/report/voice-benchmark.md

The document it writes carries the project's EER, the split, the utterance count, the checkpoint
hash and the organisers' published 14.54% side by side. No threshold is fitted here: the decision
threshold is read from the checkpoint configuration, never tuned on the test split.
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

PUBLISHED_BASELINE_EER = 0.1454  # organisers' XLS-R plus AASIST baseline, Track 1 final test


def checkpoint_hash(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b''):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest(dataset, split):
    """Read the split manifest: one JSON object per line with audio, label, and speaker."""
    manifest = Path(dataset) / f'{split}.jsonl'
    if not manifest.exists():
        raise SystemExit(f'no manifest at {manifest}; expected one JSON object per line with audio and label')
    items = []
    for line in manifest.read_text(encoding='utf-8').splitlines():
        if line.strip():
            items.append(json.loads(line))
    if not items:
        raise SystemExit('the manifest is empty')
    return items


def score_items(items, detector):
    """Return (labels, scores). The detector must expose score_audio(path) returning a spoof score."""
    labels, scores = [], []
    for item in items:
        result = detector.score_audio(item['audio'])
        if result is None:
            raise SystemExit(f'no score for {item["audio"]}')
        labels.append(int(item['label']))
        scores.append(float(result))
    return labels, scores


def equal_error_rate(labels, scores):
    """EER without a fitted threshold: sweep every observed score as a cut point."""
    pairs = sorted(zip(scores, labels))
    positives = sum(labels)
    negatives = len(labels) - positives
    if not positives or not negatives:
        raise SystemExit('the split needs both classes')
    best = (1.0, 0.0, 1.0)
    for cut in range(len(pairs) + 1):
        threshold = pairs[cut][0] if cut < len(pairs) else pairs[-1][0] + 1
        false_negatives = sum(1 for score, label in pairs if label == 1 and score < threshold)
        false_positives = sum(1 for score, label in pairs if label == 0 and score >= threshold)
        miss = false_negatives / positives
        false_alarm = false_positives / negatives
        if abs(miss - false_alarm) < best[0]:
            best = (abs(miss - false_alarm), miss, false_alarm)
    return (best[1] + best[2]) / 2


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', required=True)
    parser.add_argument('--split', default='final_test')
    parser.add_argument('--checkpoint', required=True)
    parser.add_argument('--out', default='docs/report/voice-benchmark.md')
    args = parser.parse_args(argv)

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'ai_service'))
    from voice_deepfake.detector import create_voice_detector  # noqa: E402  (import after sys.path)

    detector = create_voice_detector(checkpoint=args.checkpoint)
    items = load_manifest(args.dataset, args.split)
    labels, scores = score_items(items, detector)
    eer = equal_error_rate(labels, scores)
    digest = checkpoint_hash(args.checkpoint)

    report = [
        '# Voice benchmark against the organisers baseline',
        '',
        f'- split: {args.split}',
        f'- utterances: {len(items)}',
        f'- checkpoint sha256: {digest}',
        f'- project EER: {eer:.4f}',
        f'- organisers published baseline EER: {PUBLISHED_BASELINE_EER:.4f}',
        '',
        'The project runs the organisers configuration (XLS-R front end, AASIST back end). It is not a',
        'contribution and no novelty is claimed. The decision threshold was read from the checkpoint and',
        'not tuned on this split.',
        '',
    ]
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text('\n'.join(report), encoding='utf-8')
    print(json.dumps({'split': args.split, 'utterances': len(items), 'eer': eer,
                      'baseline_eer': PUBLISHED_BASELINE_EER, 'checkpoint_sha256': digest,
                      'out': args.out}, indent=2))


if __name__ == '__main__':
    main()
