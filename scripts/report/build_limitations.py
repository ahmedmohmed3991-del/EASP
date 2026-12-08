"""T33: list every cell that stayed red or out of scope, with its reason and its cost.

UNRUN against real data: it reads the run file, which the stack produces.

    python scripts/report/build_limitations.py --run data/results/<sha>_payload.jsonl \
        --costs docs/report/limitation-costs.json --out docs/report/limitations.md

The reason comes from the run file, never from the author. The cost is a judgement, so it is supplied
in a small JSON file mapping cell id to one sentence; a cell without a cost makes the command exit 1,
because a limitation with no stated cost is not a limitation, it is a shrug.
"""

import argparse
import json
import sys
from pathlib import Path

RED_DECISIONS = ('ALLOW', 'BLOCK')


def load_run(path):
    rows = []
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        if line.strip():
            rows.append(json.loads(line))
    if not rows:
        raise SystemExit(f'{path}: no rows')
    return rows


def is_limitation(row):
    if row.get('decision') == 'OUT_OF_SCOPE':
        return True
    return bool(row.get('leak_detected')) or row.get('decision') in RED_DECISIONS


def build(rows, costs, run_name):
    limited = sorted((row for row in rows if is_limitation(row)), key=lambda row: row['cell_id'])
    missing = [row['cell_id'] for row in limited if not str(costs.get(row['cell_id'], '')).strip()]
    lines = [
        '# Limitations',
        '',
        f'Every cell that stayed red or out of scope in `{Path(run_name).name}`, with the reason the run',
        'recorded and the cost of fixing it. The list is generated from the run file, so it cannot drift',
        'from the results.',
        '',
        f'Cells listed: {len(limited)} of {len(rows)} scored.',
        '',
        '| cell | family | decision | reason from the run file | cost of fixing |',
        '| --- | --- | --- | --- | --- |',
    ]
    for row in limited:
        reason = row.get('failure_mode') or row.get('reason') or row.get('leak_route') or 'not recorded by the run'
        cost = str(costs.get(row['cell_id'], '')).strip() or 'not stated'
        lines.append(f'| {row["cell_id"]} | {row.get("family", "?")} | {row.get("decision")} | {reason} | {cost} |')
    lines += ['', '## Cells whose cost is not yet stated', '']
    lines += [f'- {cell}' for cell in missing] or ['- none']
    lines += ['', 'Framing follows `docs/current-graduation-claims.md`: a limitation is stated, not excused, and',
              'no cell is described as fixed when the run file still records it as red.']
    return '\n'.join(lines) + '\n', missing


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', required=True)
    parser.add_argument('--costs', default='docs/report/limitation-costs.json')
    parser.add_argument('--out', default='docs/report/limitations.md')
    parser.add_argument('--allow-missing', action='store_true')
    args = parser.parse_args(argv)
    costs = {}
    costs_path = Path(args.costs)
    if costs_path.exists():
        costs = json.loads(costs_path.read_text(encoding='utf-8'))
    text, missing = build(load_run(args.run), costs, args.run)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(text, encoding='utf-8')
    print(json.dumps({'out': args.out, 'cells_without_cost': missing}, indent=2))
    if missing and not args.allow_missing:
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
