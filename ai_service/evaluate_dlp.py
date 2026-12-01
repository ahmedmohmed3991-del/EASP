"""Repeatable synthetic span evaluation; reports contain no matched values."""
import argparse
import json
import os
import re
import time
import math
from datetime import datetime, timezone
from statistics import median
from collections import Counter
from pathlib import Path
from dlp.engine import DLPEngine


def evaluate(samples):
    engine = DLPEngine()
    totals = Counter()
    languages = {}
    durations = []
    details = []
    for sample in samples:
        expected = Counter()
        next_occurrence = {}
        for entity_type, value in sample['entities']:
            key = (entity_type, value)
            start = sample['text'].index(value, next_occurrence.get(key, 0))
            next_occurrence[key] = start + len(value)
            expected[(entity_type, start, start + len(value))] += 1
        started = time.perf_counter()
        detected = Counter((e['entity_type'], e['start'], e['end'])
                           for e in engine.scan_and_redact(sample['text'])['entities'])
        durations.append((time.perf_counter() - started) * 1000)
        tp = sum((expected & detected).values())
        fp, fn = sum((detected - expected).values()), sum((expected - detected).values())
        totals.update(tp=tp, fp=fp, fn=fn)
        language = 'Arabic present' if re.search(r'[\u0600-\u06ff]', sample['text']) else 'English / other'
        languages.setdefault(language, Counter()).update(samples=1, tp=tp, fp=fp, fn=fn)
        if fp or fn:
            details.append({'sample': sample['id'], 'challenge': sample.get('challenge', False),
                            'false_positives': fp, 'missed_entities': fn})
    tp, fp, fn = (totals[key] for key in ('tp', 'fp', 'fn'))
    return {'dataset': 'synthetic-egypt-dlp', 'samples': len(samples),
            'generatedAt': datetime.now(timezone.utc).isoformat(),
            'contextualArabicConfigured': bool(os.environ.get('ARABIC_NER_PATH')),
            'latencyMs': {'median': round(median(durations), 2), 'p95': round(sorted(durations)[math.ceil(len(durations) * .95) - 1], 2), 'maximum': round(max(durations), 2)},
            'languageGroups': [{'language': name, **dict(counts)} for name, counts in languages.items()],
            'true_positives': tp, 'false_positives': fp, 'missed_entities': fn,
            'precision': round(tp / (tp + fp), 4) if tp + fp else None,
            'recall': round(tp / (tp + fn), 4) if tp + fn else None,
            'failures': details,
            'limits': 'Small synthetic suite, not a production accuracy estimate. Includes unsupported free-form/single-token names and unlabeled IDs.'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    samples = json.loads((Path(__file__).parent / 'tests/fixtures/egypt_dlp.json').read_text(encoding='utf-8'))
    report = json.dumps(evaluate(samples), ensure_ascii=False, indent=2) + '\n'
    if args.output:
        args.output.write_text(report, encoding='utf-8')
    print(report)
