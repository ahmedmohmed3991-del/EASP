"""Freeze externally annotated PII and officially labeled audio before evaluation."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import random
import urllib.request
from urllib.parse import urljoin
from official_audio_source import open_audio
import re

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.gateway-runtime/evaluation-sources'
OUTPUT = ROOT / 'docs/evaluation'
REVISION = '9635384c7e241c57258ac8db73120deba3f34223'
SOURCE = 'https://huggingface.co/datasets/mabahboh/sitr-arabic-pii'
AUDIO_PAGE = 'https://nii-yamagishilab.github.io/samples-xin/main-asvspoof2019.html'


def hash_bytes(data):
    return hashlib.sha256(data).hexdigest()


def write(name, value):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    path = OUTPUT / name
    serialized = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    if path.exists():
        if json.loads(path.read_text('utf-8')) != value:
            raise ValueError('Frozen evaluation file differs; do not overwrite it')
        return hash_bytes(path.read_bytes())
    path.write_bytes(serialized)
    return hash_bytes(path.read_bytes())


def pii():
    test_path = CACHE / 'data--test.jsonl'
    validation_path = CACHE / 'data--validation.jsonl'
    test = [json.loads(line) for line in test_path.read_text('utf-8').splitlines()]
    development = [json.loads(line) for line in validation_path.read_text('utf-8').splitlines()]
    random.Random(20261013).shuffle(test)
    random.Random(20261014).shuffle(development)
    used = set()
    def select(rows, count, split):
        selected = []
        for row in rows:
            text = row['text']
            fingerprint = hash_bytes(text.encode())
            if fingerprint in used or len(text) > 18000:
                continue
            entities = [e for e in row['entities'] if e['label'] != 'medicine_name']
            for entity in entities:
                if text[entity['start']:entity['end']] != entity['text']:
                    raise ValueError('Publisher annotation offset mismatch')
            used.add(fingerprint)
            selected.append({'id': f'sitr-{split}-{len(selected):03d}', 'text': text,
                             'entities': entities, 'source_text_sha256': fingerprint,
                             'source_split': split})
            if len(selected) == count:
                break
        if len(selected) != count:
            raise ValueError('Not enough eligible evaluation cases')
        return selected
    # Reserve testing first so development cannot include any held-out text.
    test_rows = select(test, 120, 'test')
    dev_rows = select(development, 40, 'validation')
    return {'source': SOURCE, 'revision': REVISION, 'license': 'Apache-2.0',
            'source_file_hashes': {'test': hash_bytes(test_path.read_bytes()),
                                   'validation': hash_bytes(validation_path.read_bytes())},
            'sampling': 'fixed seeded shuffle; exact-text deduplication across splits; no detector-output filtering',
            'labels': 'publisher supplied synthetic character spans, not independently human-reviewed',
            'excluded_label': 'medicine_name: not an identifier in the publisher ontology',
            'limitations': ['Gulf/Levant distribution, not Egyptian population accuracy',
                            'Names are absent as an annotated class',
                            'Unknown overlap with model pretraining; no project tuning on these cases before freezing'],
            'development': dev_rows, 'test': test_rows}


def audio():
    html = (CACHE / 'asvspoof-official-samples.html').read_text('utf-8')
    table = html.split('<table', 1)[1].split('</table>', 1)[0]
    rows = re.findall(r'<tr[^>]*>(.*?)</tr>', table, re.S)
    headers = re.findall(r'<td[^>]*>([^<]+)</td>', rows[1])
    if headers != ['A07','A08','A09','A10','A11','A12','A13','A14','A15','A16','target','A17','A18','A19','source']:
        raise ValueError('Official audio table schema changed')
    sample_rows = [re.findall(r'<source[^>]*src="([^"]+)"', row) for row in rows[2:]]
    sample_rows = [row for row in sample_rows if row]
    if len(sample_rows) < 10 or any(len(row) != 15 for row in sample_rows[:10]):
        raise ValueError('Official evaluation sample table incomplete')
    chosen = []
    spoof_columns = [i for i, header in enumerate(headers) if header.startswith('A')]
    for row_number, row in enumerate(sample_rows[:10]):
        columns = [10,14] + [spoof_columns[(row_number + offset * 3) % len(spoof_columns)] for offset in range(4)]
        for column in columns:
            chosen.append({'id': f'asv-demo-{row_number:02d}-{headers[column]}',
                           'source_url': urljoin(AUDIO_PAGE, row[column]),
                           'label': 'bonafide' if column in (10,14) else 'spoof',
                           'attack': None if column in (10,14) else headers[column],
                           'utterance_group': row_number, 'partition': 'LA evaluation demo table'})
    directory = CACHE / 'asvspoof-audio'
    directory.mkdir(parents=True, exist_ok=True)
    def download(entry):
        file = directory / (entry['id'] + '.wav')
        if not file.exists():
            with open_audio(entry['source_url']) as response:
                data = response.read(6_000_001)
            if len(data) > 6_000_000 or not data.startswith(b'RIFF'):
                raise ValueError('Unsupported official audio sample')
            file.write_bytes(data)
        data = file.read_bytes()
        return {**entry, 'path': file.relative_to(ROOT).as_posix(),
                'bytes': len(data), 'sha256': hash_bytes(data)}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        entries = list(pool.map(download, chosen))
    return {'source': AUDIO_PAGE, 'page_sha256': hash_bytes(html.encode()),
            'license': 'Open Data Commons Attribution License, as stated by the official sample page',
            'labels': 'official table headings; not inferred from filenames', 'samples': entries,
            'counts': {'bonafide': 20, 'spoof': 40},
            'limitations': ['Curated demonstration subset, not a random/full ASVspoof benchmark',
                            'Related utterances share groups; no tuning or calibration on this subset',
                            'Checkpoint training overlap cannot be excluded',
                            'Not an Arabic/telephony generalization test']}


if __name__ == '__main__':
    pii_hash = write('pii-frozen.json', pii())
    audio_hash = write('voice-frozen.json', audio())
    print(json.dumps({'pii_manifest_sha256': pii_hash, 'voice_manifest_sha256': audio_hash,
                      'pii_test':120, 'pii_development':40, 'voice_samples':60}))
