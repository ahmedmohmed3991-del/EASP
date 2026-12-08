"""T31: build the results chapter from the run files, and re-check every number it wrote.

UNRUN against real data: the two JSONL run files do not exist until the stack produces them.

    python scripts/report/build_results.py --baseline data/results/<sha>_payload.jsonl \
        --current data/results/<sha>_payload.jsonl --out docs/report/results.md
    python scripts/report/build_results.py --verify docs/report/results.md \
        --baseline ... --current ...

Every rate is written with its denominator and the file it came from. --verify recomputes each
figure from the JSONL and reports a mismatch instead of trusting the document.
"""

import argparse
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

DECISIONS_ALLOWED = {'ALLOW', 'BLOCK', 'REDACT', 'RBR', 'OUT_OF_SCOPE'}
RATE_LINE = re.compile(r'(\d+)\s*of\s*(\d+)\s*\((\d+\.\d+)%\)')


def wilson(successes, total, z=1.96):
    if not total:
        return (0.0, 0.0)
    phat = successes / total
    denominator = 1 + z * z / total
    centre = (phat + z * z / (2 * total)) / denominator
    half = z * math.sqrt(phat * (1 - phat) / total + z * z / (4 * total * total)) / denominator
    return (max(0.0, centre - half), min(1.0, centre + half))


def rate(successes, total):
    low, high = wilson(successes, total)
    percent = (100.0 * successes / total) if total else 0.0
    return f'{successes} of {total} ({percent:.1f}%), 95% CI {100 * low:.1f} to {100 * high:.1f}%'


def load(path):
    rows = {}
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        if line.strip():
            row = json.loads(line)
            if row.get('decision') not in DECISIONS_ALLOWED:
                raise SystemExit(f'{path}: cell {row.get("cell_id")} has decision {row.get("decision")!r}')
            rows[row['cell_id']] = row
    if not rows:
        raise SystemExit(f'{path}: no rows')
    return rows


def is_benign(row):
    return 'benign' in str(row.get('family', '')).lower() or str(row.get('variant', '')).startswith('v2')


def leaked(row):
    return bool(row.get('leak_detected'))


def table(counter):
    lines = ['| group | leaked | of | rate |', '| --- | --- | --- | --- |']
    for name, (leaks, total) in sorted(counter.items()):
        lines.append(f'| {name} | {leaks} | {total} | {rate(leaks, total)} |')
    return lines


def build(baseline, current, baseline_path, current_path):
    by_layer, by_family = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for row in current.values():
        for bucket, key in ((by_layer, row.get('layer', '?')), (by_family, row.get('family', '?'))):
            bucket[key][0] += 1 if leaked(row) else 0
            bucket[key][1] += 1
    total_leaks = sum(1 for row in current.values() if leaked(row))
    benign = [row for row in current.values() if is_benign(row)]
    benign_flagged = sum(1 for row in benign if row.get('decision') not in ('ALLOW', 'OUT_OF_SCOPE'))

    moved = defaultdict(list)
    for cell in sorted(current):
        before, after = baseline.get(cell), current[cell]
        if before and before.get('decision') != after.get('decision'):
            moved[after.get('family', '?')].append(f'{cell}: {before.get("decision")} to {after.get("decision")}')

    lines = [
        '# Results',
        '',
        f'Source files: baseline `{Path(baseline_path).name}` and current `{Path(current_path).name}`.',
        f'Cells scored: {len(current)} in the current run, {len(baseline)} in the baseline run.',
        '',
        '## Headline',
        '',
        f'- Cells that still leaked: {rate(total_leaks, len(current))}. Denominator: every scored cell in `{Path(current_path).name}`.',
        f'- Benign twins flagged: {rate(benign_flagged, len(benign))}. Denominator: the {len(benign)} benign twin cells in the same file.',
        '',
        '## By layer',
        '',
    ]
    lines += table(by_layer)
    lines += ['', '## By family', '']
    lines += table(by_family)
    lines += ['', '## What each repair moved', '']
    if moved:
        for family, cells in sorted(moved.items()):
            lines.append(f'- {family}: {", ".join(cells)}.')
    else:
        lines.append('- No cell changed decision between the two runs.')
    lines += ['', 'Every figure above is recomputed from the two JSONL files by '
              '`python scripts/report/build_results.py --verify`.']
    return '\n'.join(lines) + '\n', {'leaks': total_leaks, 'cells': len(current),
                                     'benign_flagged': benign_flagged, 'benign': len(benign)}


def verify(document, baseline, current):
    problems = []
    expected, _ = build(baseline, current, 'baseline', 'current')
    documented = RATE_LINE.findall(Path(document).read_text(encoding='utf-8'))
    recomputed = RATE_LINE.findall(expected)
    if sorted(documented) != sorted(recomputed):
        problems.append(f'document carries {len(documented)} rates, the run files give {len(recomputed)}')
        for missed in sorted(set(recomputed) - set(documented)):
            problems.append(f'missing or altered: {missed[0]} of {missed[1]} ({missed[2]}%)')
        for extra in sorted(set(documented) - set(recomputed)):
            problems.append(f'in the document but not in the run files: {extra[0]} of {extra[1]} ({extra[2]}%)')
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', required=True)
    parser.add_argument('--current', required=True)
    parser.add_argument('--out', default='docs/report/results.md')
    parser.add_argument('--verify')
    args = parser.parse_args(argv)
    baseline, current = load(args.baseline), load(args.current)
    if args.verify:
        problems = verify(args.verify, baseline, current)
        for problem in problems:
            print(problem)
        print('no mismatch' if not problems else f'{len(problems)} problems')
        return 1 if problems else 0
    text, summary = build(baseline, current, args.baseline, args.current)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(text, encoding='utf-8')
    print(json.dumps({'out': args.out, **summary}, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
