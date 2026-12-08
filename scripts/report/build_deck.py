"""T34: the 12 to 14 slide defence deck, with every number taken from the results chapter.

UNRUN against real data: docs/report/results.md does not exist until the runs do. The script writes a
slide outline rather than a .pptx, so the content can be reviewed in the repository and rendered to
slides afterwards without a binary in version control.

    python scripts/report/build_deck.py --results docs/report/results.md --out docs/report/deck.md
    python scripts/report/build_deck.py --results docs/report/results.md --check docs/report/deck.md

--check fails when a number on a slide does not appear in the results chapter, which is the acceptance
line: every number on a slide appears in docs/report/results.md.
"""

import argparse
import re
import sys
from pathlib import Path

RATE = re.compile(r'(\d+)\s*of\s*(\d+)\s*\((\d+\.\d+)%\)')

SLIDES = [
    ('The problem', 'Sensitive Arabic text, documents and speech leave the boundary unprotected.'),
    ('Why Arabic', 'The Arabic surface is wider than the Latin one: bidi controls, tatweel, presentation forms, dotless spellings and dialect.'),
    ('What was measured', 'A frozen matrix of cells, scored by runners, with every rate carrying a denominator.'),
    ('The matrix', 'Payload, channel, control plane and cross-modality cells, each with an expected outcome and a failure mode.'),
    ('Headline: what still leaks', 'HEADLINE_LEAK'),
    ('Headline: the cost in false positives', 'HEADLINE_BENIGN'),
    ('Repair one', 'The first repair and the cells it moved, named from the results chapter.'),
    ('Repair two', 'The second repair and the cells it moved.'),
    ('Repair three', 'The third repair and the cells it moved.'),
    ('Repair four', 'The fourth repair and the cells it moved.'),
    ('What stayed open', 'Every red or out-of-scope cell, with its reason, from the limitations chapter.'),
    ('What comes next', 'The harnesses that need data or a stack, and what each one will produce.'),
    ('Limits of this work', 'Synthetic coverage, not overall accuracy; the baseline configuration, not a new model.'),
]


def build(results_text):
    rates = RATE.findall(results_text)
    headline_leak = rates[0] if rates else ('0', '0', '0.0')
    headline_benign = rates[1] if len(rates) > 1 else ('0', '0', '0.0')
    lines = ['# Defence deck outline', '',
             f'{len(SLIDES)} slides. Every number below is copied from the results chapter, with its denominator.',
             '']
    for index, (title, body) in enumerate(SLIDES, start=1):
        body = body.replace('HEADLINE_LEAK', f'Cells that still leaked: {headline_leak[0]} of {headline_leak[1]} ({headline_leak[2]}%).')
        body = body.replace('HEADLINE_BENIGN', f'Benign twins flagged: {headline_benign[0]} of {headline_benign[1]} ({headline_benign[2]}%).')
        lines += [f'## {index}. {title}', '', body, '']
    return '\n'.join(lines) + '\n'


def check(outline, results_text):
    allowed = {match for match in RATE.findall(results_text)}
    problems = []
    for number, line in enumerate(outline.splitlines(), start=1):
        for match in RATE.finditer(line):
            if match.groups() not in allowed:
                problems.append(f'line {number}: {match.group(0)} does not appear in the results chapter')
    slides = sum(1 for line in outline.splitlines() if line.startswith('## '))
    if not 12 <= slides <= 14:
        problems.append(f'{slides} slides; the acceptance line is 12 to 14')
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--results', default='docs/report/results.md')
    parser.add_argument('--out', default='docs/report/deck.md')
    parser.add_argument('--check')
    args = parser.parse_args(argv)
    results_text = Path(args.results).read_text(encoding='utf-8')
    if args.check:
        problems = check(Path(args.check).read_text(encoding='utf-8'), results_text)
        for problem in problems:
            print(problem)
        print('no mismatch' if not problems else f'{len(problems)} problems')
        return 1 if problems else 0
    text = build(results_text)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(text, encoding='utf-8')
    print(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
