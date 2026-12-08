"""T39: every number in the deck, the report and the summary must agree and carry a denominator.

    python scripts/report/check_numbers.py \
        --deck docs/report/defence-deck.pptx \
        --report docs/report/results.md \
        --summary docs/report/summary.md

Exit 0 when the three documents agree and every rate carries a denominator; exit 1 with one line
per problem. A rate is a percentage or a bare decimal between 0 and 1. A denominator is written as
"of 48", "n=48", "12/48", "(48)" or "/48" on the same line.
"""

import argparse
import json
import re
import sys
import zipfile
from dataclasses import dataclass, asdict
from pathlib import Path
from xml.etree import ElementTree

RATE = re.compile(r'(?<![\w.])(\d+(?:\.\d+)?)\s*%|(?<![\w.])(0\.\d+)(?![\w.])')
DENOMINATOR = re.compile(r'\bof\s+\d+|\bn\s*=\s*\d+|\d+\s*/\s*\d+|\(\s*\d+\s*\)|/\s*\d+\b')


@dataclass
class Claim:
    document: str
    line: int
    label: str
    value: str
    has_denominator: bool

    @property
    def key(self):
        return re.sub(r'\s+', ' ', self.label).strip().lower()


def _lines_from_pptx(path):
    """Read slide text without a dependency: a pptx is a zip of XML slides."""
    text = []
    with zipfile.ZipFile(path) as archive:
        slides = sorted(name for name in archive.namelist()
                        if re.fullmatch(r'ppt/slides/slide\d+\.xml', name))
        for name in slides:
            root = ElementTree.fromstring(archive.read(name))
            for node in root.iter():
                if node.tag.endswith('}t') and node.text:
                    text.append(node.text)
    return text


def read_document(path):
    path = Path(path)
    if not path.exists():
        raise SystemExit(f'missing document: {path}')
    if path.suffix.lower() == '.pptx':
        return _lines_from_pptx(path)
    return path.read_text(encoding='utf-8').splitlines()


def claims(document, lines):
    found = []
    for number, line in enumerate(lines, start=1):
        for match in RATE.finditer(line):
            value = match.group(1) if match.group(1) else match.group(2)
            prefix = line[:match.start()]
            # The label is the words before the first digit, so "12 of 48 cells (25%)" and
            # "25% (12 of 48 cells)" share one key.
            words = re.split(r'[0-9]', prefix)[0].strip(' :=-(')
            found.append(Claim(document=document, line=number,
                               label=(words or prefix[-40:]).strip(),
                               value=value, has_denominator=bool(DENOMINATOR.search(line))))
    return found


def check(documents):
    """documents: mapping name -> list of lines. Returns (problems, claims)."""
    problems, collected = [], {}
    for name, lines in documents.items():
        collected[name] = claims(name, lines)
        for claim in collected[name]:
            if not claim.has_denominator:
                problems.append(f'{name}:{claim.line}: {claim.value} has no denominator ({claim.label})')

    by_key = {}
    for name, found in collected.items():
        for claim in found:
            by_key.setdefault(claim.key, {}).setdefault(name, set()).add(claim.value)
    for key, per_document in by_key.items():
        values = {value for found in per_document.values() for value in found}
        if len(values) > 1:
            rendered = '; '.join(f'{name}={sorted(found)}' for name, found in sorted(per_document.items()))
            problems.append(f'figure "{key}" differs between documents: {rendered}')

    if 'results' in documents:
        known = {(claim.key, claim.value) for claim in collected['results']}
        for name, found in collected.items():
            if name == 'results':
                continue
            for claim in found:
                if (claim.key, claim.value) not in known:
                    problems.append(f'{name}:{claim.line}: {claim.value} for "{claim.key}" does not appear in results')
    return problems, collected


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--deck')
    parser.add_argument('--report', default='docs/report/results.md')
    parser.add_argument('--summary')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    paths = {'results': args.report}
    if args.deck:
        paths['deck'] = args.deck
    if args.summary:
        paths['summary'] = args.summary
    documents = {name: read_document(path) for name, path in paths.items()}
    problems, collected = check(documents)

    if args.json:
        print(json.dumps({'problems': problems,
                          'claims': {name: [asdict(claim) for claim in found] for name, found in collected.items()}},
                         ensure_ascii=False, indent=2))
    else:
        total = sum(len(found) for found in collected.values())
        print(f'{total} numeric claims across {len(documents)} documents')
        for problem in problems:
            print(f'  {problem}')
        print('no mismatch' if not problems else f'{len(problems)} problems')
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())
