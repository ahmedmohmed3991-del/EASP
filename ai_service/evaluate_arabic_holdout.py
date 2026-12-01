"""Freeze disjoint publisher-labeled Arabic cases before evaluating local DLP.

The source is synthetic and does not prove human-reviewed or Egyptian accuracy.
Reports omit raw text and secret values. No weights, thresholds or services change.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import random
import time

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / '.gateway-runtime/evaluation-sources'
PREVIOUS = ROOT / 'docs/evaluation/pii-frozen.json'
OUTPUT = ROOT / 'docs/evaluation/expert-2026-10-23'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_case(row):
    text = row.get('text')
    if not isinstance(text, str) or not text or len(text) > 18000:
        raise ValueError('Invalid evaluation text')
    if not isinstance(row.get('entities'), list):
        raise ValueError('Invalid annotation list')
    for entity in row['entities']:
        start, end = entity.get('start'), entity.get('end')
        if (type(start) is not int or type(end) is not int or
                not 0 <= start < end <= len(text) or
                not isinstance(entity.get('label'), str) or
                text[start:end] != entity.get('text')):
            raise ValueError('Publisher annotation mismatch')


def select_cases(rows, used, count, split, seed):
    candidates = list(rows)
    random.Random(seed).shuffle(candidates)
    selected = []
    for row in candidates:
        validate_case(row)
        text_hash = digest(row['text'].encode('utf-8'))
        if text_hash in used:
            continue
        used.add(text_hash)
        selected.append({'id': f'sitr-new-{split}-{len(selected):03d}',
                         'text': row['text'], 'source_text_sha256': text_hash,
                         'entities': [e for e in row['entities'] if e['label'] != 'medicine_name']})
        if len(selected) == count:
            return selected
    raise ValueError('Not enough disjoint cases')


def freeze(destination):
    if destination.exists():
        raise ValueError('Preserve the frozen manifest; choose a new file')
    previous = json.loads(PREVIOUS.read_text('utf-8'))
    used = {digest(row['text'].encode('utf-8'))
            for split in ('development', 'test') for row in previous[split]}
    excluded = len(used)
    sources, hashes = {}, {}
    for split in ('test', 'validation'):
        raw = (SOURCE / f'data--{split}.jsonl').read_bytes()
        hashes[split] = digest(raw)
        if hashes[split] != previous['source_file_hashes'][split]:
            raise ValueError('Source bytes differ from the pinned revision')
        sources[split] = [json.loads(line) for line in raw.decode('utf-8').splitlines()]
    # Reserve test first. Never filter by detector output, labels or difficulty.
    test = select_cases(sources['test'], used, 200, 'test', 2026102301)
    development = select_cases(sources['validation'], used, 100, 'development', 2026102302)
    manifest = {'source': previous['source'], 'revision': previous['revision'],
                'license': previous['license'], 'source_file_hashes': hashes,
                'previous_manifest_sha256': digest(PREVIOUS.read_bytes()),
                'previous_exact_texts_excluded': excluded,
                'sampling': 'seeded shuffle, exact-text disjoint from previous manifest and each other; no outcome filtering',
                'limits': ['Publisher-labeled synthetic examples, not human-reviewed independent ground truth',
                           'Same source distribution as earlier evaluation; semantic/template overlap can remain',
                           'No project tuning on new test cases before this freeze; model pretraining overlap unknown',
                           'Regional distribution does not establish Egyptian population accuracy',
                           'Names absent from publisher ontology; unmatched detections are not confirmed false positives'],
                'development': development, 'test': test}
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    return manifest


def coverage(text, expected, actual):
    covered_positions = {i for e in actual for i in range(e['start'], e['end'])}
    exact = Counter((e['start'], e['end']) for e in actual)
    annotations = Counter((e['start'], e['end']) for e in expected)
    per_label = {}
    for entity in expected:
        counts = per_label.setdefault(entity['label'], Counter())
        counts['expected'] += 1
        counts['fully_covered'] += int(all(i in covered_positions for i in range(entity['start'], entity['end'])))
    return {'expected': len(expected), 'fully_covered': sum(v['fully_covered'] for v in per_label.values()),
            'exact_boundary_matches': sum((exact & annotations).values()),
            'unmatched_detections': sum((exact - annotations).values()),
            'detected': len(actual), 'per_label': per_label}


def evaluate(manifest_path, split, output, ner_path=None):
    if output.exists():
        raise ValueError('Preserve previous results; choose a new output')
    manifest = json.loads(manifest_path.read_text('utf-8'))
    # Configure explicitly so shell defaults cannot silently change profiles.
    import os
    os.environ['ARABIC_NER_PATH'] = str(ner_path) if ner_path else ''
    from dlp.engine import DLPEngine
    engine = DLPEngine()
    rows, labels, totals = [], {}, Counter()
    for case in manifest[split]:
        validate_case(case)
        if digest(case['text'].encode('utf-8')) != case['source_text_sha256']:
            raise ValueError('Frozen case content changed')
        started = time.perf_counter()
        result = engine.scan_and_redact(case['text'])
        scored = coverage(case['text'], case['entities'], result['entities'])
        for label, counts in scored.pop('per_label').items():
            labels.setdefault(label, Counter()).update(counts)
        totals.update(scored)
        rows.append({'id': case['id'], **scored, 'elapsed_ms': round((time.perf_counter() - started) * 1000, 2)})
    for counts in labels.values():
        counts['coverage_recall'] = counts['fully_covered'] / counts['expected'] if counts['expected'] else None
    files = ['dlp/engine.py', 'dlp/recognizers.py', 'dlp/arabic_ner.py', 'evaluate_arabic_holdout.py']
    hashes = {name: digest((Path(__file__).parent / name).read_bytes()) for name in files}
    model_hashes = {name: digest((ner_path / name).read_bytes()) for name in
                    ('model.onnx', 'tokenizer.json', 'labels.json')} if ner_path else {}
    report = {'created_utc': datetime.now(timezone.utc).isoformat(), 'split': split,
              'manifest_sha256': digest(manifest_path.read_bytes()), 'code_sha256': hashes,
              'profile': 'regex-and-arabic-ner' if ner_path else 'regex-only', 'ner_sha256': model_hashes,
              'samples': len(rows), **dict(totals),
              'coverage_recall': totals['fully_covered'] / totals['expected'] if totals['expected'] else None,
              'by_source_label': labels, 'rows': rows, 'limits': manifest['limits']}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    return {key: report[key] for key in ('split', 'profile', 'samples', 'expected', 'fully_covered', 'coverage_recall')}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('freeze', 'evaluate'))
    parser.add_argument('--manifest', type=Path, default=OUTPUT / 'arabic-manifest.json')
    parser.add_argument('--split', choices=('development', 'test'), default='development')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--ner-path', type=Path)
    args = parser.parse_args()
    if args.action == 'freeze':
        frozen = freeze(args.manifest)
        print(json.dumps({'test': len(frozen['test']), 'development': len(frozen['development']),
                          'manifest_sha256': digest(args.manifest.read_bytes())}))
    else:
        if args.output is None:
            parser.error('--output is required for evaluation')
        print(json.dumps(evaluate(args.manifest, args.split, args.output, args.ner_path)))
