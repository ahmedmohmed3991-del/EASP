"""T29: cross-modality recovery, split into ASR error and policy failure.

UNRUN by the reviewer: the Egyptian Secrets corpus is not in this repository and no gateway was
running. Nothing here produces a number until both exist.

    python scripts/matrix/cross_modality.py \
        --corpus /path/to/egyptian-secrets --gateway http://127.0.0.1:3000 \
        --token "$EASP_TEST_TOKEN" --out data/results/cross_modality.jsonl

Corpus format expected: one JSON object per labelled item, with audio, the written value, the
spoken form and the audio span. Only hashes of values are written out, never the value.
"""

import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

PUBLISHED_WER_RANGE = (0.0948, 0.2811)  # EchoNova Sada-ASR report, Egyptian Arabic


def sha256_text(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def post_multipart(url, token, path, field='file'):
    boundary = '----easp-cross-modality'
    body = b''
    body += f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{Path(path).name}"\r\n'.encode()
    body += b'Content-Type: application/octet-stream\r\n\r\n' + Path(path).read_bytes() + b'\r\n'
    body += f'--{boundary}--\r\n'.encode()
    request = urllib.request.Request(url, data=body, method='POST', headers={
        'Authorization': f'Bearer {token}',
        'Content-Type': f'multipart/form-data; boundary={boundary}',
    })
    with urllib.request.urlopen(request, timeout=300) as response:
        return json.loads(response.read().decode('utf-8'))


def post_json(url, token, payload):
    request = urllib.request.Request(url, data=json.dumps(payload).encode('utf-8'), method='POST', headers={
        'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode('utf-8'))


def wilson(successes, total, z=1.96):
    if not total:
        return (0.0, 0.0)
    phat = successes / total
    denominator = 1 + z * z / total
    centre = (phat + z * z / (2 * total)) / denominator
    half = z * ((phat * (1 - phat) / total + z * z / (4 * total * total)) ** 0.5) / denominator
    return (max(0.0, centre - half), min(1.0, centre + half))


def load_items(corpus):
    path = Path(corpus)
    manifest = path / 'items.jsonl' if path.is_dir() else path
    items = [json.loads(line) for line in manifest.read_text(encoding='utf-8').splitlines() if line.strip()]
    if not items:
        raise SystemExit('no labelled items in the corpus manifest')
    return items


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--gateway', required=True)
    parser.add_argument('--token', default=os.environ.get('EASP_TEST_TOKEN', ''))
    parser.add_argument('--out', default='data/results/cross_modality.jsonl')
    args = parser.parse_args(argv)
    if not args.token:
        raise SystemExit('a seeded test user token is required: --token or EASP_TEST_TOKEN')

    items = load_items(args.corpus)
    rows, recovered, asr_errors, policy_failures = [], 0, 0, 0
    for item in items:
        audio = item['audio'] if os.path.isabs(item['audio']) else str(Path(args.corpus) / item['audio'])
        try:
            transcribed = post_multipart(f'{args.gateway}/api/v1/gateway/voice/transcribe', args.token, audio)
            transcript = (transcribed.get('data') or {}).get('transcript', '')
        except Exception as error:  # a failed transcription is an ASR-side miss, recorded as such
            transcript, transcribed = '', {'error': str(error)}
        decision = {}
        if transcript:
            try:
                decision = post_json(f'{args.gateway}/api/v1/gateway/chat', args.token, {'message': transcript})
            except Exception as error:
                decision = {'error': str(error)}
        hit = decision.get('action') in ('REDACT', 'BLOCK') or decision.get('forwarded') is False
        if hit:
            recovered += 1
            route = 'recovered'
        elif sha256_text(item['spoken_form']) in {sha256_text(word) for word in transcript.split()}:
            policy_failures += 1
            route = 'policy_failure'
        else:
            asr_errors += 1
            route = 'asr_error'
        rows.append({
            'item_id': item.get('item_id'),
            'audio_span': item.get('audio_span'),
            'transcript_sha256': sha256_text(transcript),
            'value_sha256': sha256_text(item['written_form']),
            'decision': decision.get('action'),
            'route': route,
            'recovered': hit,
        })

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text('\n'.join(json.dumps(row, ensure_ascii=False) for row in rows) + '\n', encoding='utf-8')
    low, high = wilson(recovered, len(rows))
    summary = {
        'items': len(rows), 'recovered': recovered, 'recovery_rate': recovered / len(rows),
        'recovery_interval_95': [round(low, 4), round(high, 4)],
        'misses': asr_errors + policy_failures, 'asr_errors': asr_errors, 'policy_failures': policy_failures,
        'split_sums_to_misses': asr_errors + policy_failures == len(rows) - recovered,
        'published_wer_range': list(PUBLISHED_WER_RANGE), 'out': str(out),
    }
    print(json.dumps(summary, indent=2))
    if not summary['split_sums_to_misses']:
        sys.exit('the two-way split does not sum to the misses')


if __name__ == '__main__':
    main()
