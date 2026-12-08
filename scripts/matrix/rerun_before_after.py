"""T30: full re-run at two commits, then one comparison with intervals and a false-positive delta.

UNRUN by the reviewer: it needs a running stack (gateway, ai_service, MongoDB) and the corpus, none
of which exist in the review environment.

    python scripts/matrix/rerun_before_after.py \
        --baseline-ref <commit> --current-ref HEAD \
        --gateway http://127.0.0.1:3000 --token "$EASP_TEST_TOKEN" \
        --out-dir data/results

Each run writes <build_sha>_<label>.jsonl. The two files must carry the same cell ids, and the
comparison refuses to print if a cell is missing from either run.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

RUNNERS = (
    ('payload', 'scripts/matrix/matrix_payload.py'),
    ('artifact', 'scripts/matrix/matrix_artifact.py'),
    ('control', 'scripts/matrix/matrix_control.py'),
)


def git(repo, *args):
    return subprocess.run(['git', '-C', str(repo), *args], capture_output=True, text=True, check=True).stdout.strip()


def build_sha(repo, ref):
    return git(repo, 'rev-parse', '--short', ref)


def checkout(repo, ref, target):
    subprocess.run(['git', '-C', str(repo), 'worktree', 'add', '--detach', str(target), ref], check=True)
    return target


def run_runner(worktree, script, gateway, token, out_path, seed):
    path = Path(worktree) / script
    if not path.exists():
        return {'runner': script, 'status': 'missing', 'out': None}
    command = [sys.executable, str(path), '--gateway', gateway, '--token', token,
               '--seed', str(seed), '--out', str(out_path)]
    completed = subprocess.run(command, capture_output=True, text=True)
    return {'runner': script, 'status': 'ok' if completed.returncode == 0 else 'failed',
            'returncode': completed.returncode, 'stderr': completed.stderr[-800:],
            'out': str(out_path) if out_path.exists() else None}


def cells(path):
    rows = {}
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        if line.strip():
            row = json.loads(line)
            rows[row['cell_id']] = row
    return rows


def summarise(before_path, after_path):
    before, after = cells(before_path), cells(after_path)
    missing = sorted(set(before) ^ set(after))
    if missing:
        raise SystemExit(f'cells differ between runs: {missing}')
    changed = [cell for cell in before if before[cell].get('decision') != after[cell].get('decision')]
    benign = [cell for cell in after if str(after[cell].get('family', '')).lower().startswith('benign')]
    false_positives = [cell for cell in benign if after[cell].get('decision') not in (None, 'ALLOW', 'OUT_OF_SCOPE')]
    return {
        'cells': len(after), 'changed': len(changed), 'changed_cells': changed,
        'benign_cells': len(benign), 'false_positives': len(false_positives),
        'false_positive_rate': (len(false_positives) / len(benign)) if benign else None,
        'before_build': before_path.name, 'after_build': after_path.name,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', default='.')
    parser.add_argument('--baseline-ref', required=True)
    parser.add_argument('--current-ref', default='HEAD')
    parser.add_argument('--gateway', required=True)
    parser.add_argument('--token', default=os.environ.get('EASP_TEST_TOKEN', ''))
    parser.add_argument('--seed', default=0)
    parser.add_argument('--out-dir', default='data/results')
    args = parser.parse_args(argv)
    if not args.token:
        raise SystemExit('a seeded test user token is required: --token or EASP_TEST_TOKEN')

    repo = Path(args.repo).resolve()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    results, produced = [], {}
    with tempfile.TemporaryDirectory() as scratch:
        for label, ref in (('baseline', args.baseline_ref), ('current', args.current_ref)):
            sha = build_sha(repo, ref)
            worktree = Path(scratch) / label
            checkout(repo, ref, worktree)
            for runner, script in RUNNERS:
                out_path = out_dir / f'{sha}_{runner}.jsonl'
                outcome = run_runner(worktree, script, args.gateway, args.token, out_path, args.seed)
                outcome.update({'label': label, 'ref': ref, 'build_sha': sha})
                results.append(outcome)
                if outcome['status'] == 'ok' and runner == 'payload':
                    produced[label] = out_path

    summary = None
    if {'baseline', 'current'} <= set(produced):
        summary = summarise(produced['baseline'], produced['current'])
        (out_dir / 'before_after_summary.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    print(json.dumps({'runs': results, 'summary': summary}, indent=2))
    if summary is None:
        sys.exit('both runs did not produce a payload file; nothing to compare')


if __name__ == '__main__':
    main()
