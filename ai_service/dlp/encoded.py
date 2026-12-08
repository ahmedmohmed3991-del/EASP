"""Decode encoded payloads, inspect the decoded text, and map hits back to the encoded span.

A value wrapped in base64, percent-encoding or JSON escapes is still a value. Each candidate
is decoded, scanned, and any hit is reported against the encoded span in the original text,
with the encoding and the decode depth that produced it. Depth is capped at two, and decoding
never runs on input above the configured size cap.
"""

import base64
import json
import re
import urllib.parse

DEFAULT_SIZE_CAP = 20000
DEFAULT_MAX_DEPTH = 2
MAX_CANDIDATES = 32

BASE64 = re.compile(r'(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/_-]{16,}={0,2}(?![A-Za-z0-9+/=_-])')
PERCENT = re.compile(r'(?:%[0-9A-Fa-f]{2}){6,}')
JSON_ESCAPE = re.compile(r'(?:\\(?:u[0-9A-Fa-f]{4}|n|t|r|"|/)){6,}')


def _printable(text):
    if not text:
        return False
    allowed = sum(1 for char in text if char.isprintable() or char in '\n\r\t')
    return allowed / len(text) > 0.9


def _decode_base64(candidate):
    padded = candidate + '=' * (-len(candidate) % 4)
    for decoder in (base64.b64decode, base64.urlsafe_b64decode):
        try:
            raw = decoder(padded)
        except (ValueError, TypeError):
            continue
        try:
            text = raw.decode('utf-8')
        except UnicodeDecodeError:
            continue
        if _printable(text):
            return text
    return None


def _decode_percent(candidate):
    try:
        text = urllib.parse.unquote(candidate, errors='strict')
    except (UnicodeDecodeError, ValueError):
        return None
    return text if _printable(text) else None


def _decode_json(candidate):
    try:
        text = json.loads(f'"{candidate}"')
    except (ValueError, TypeError):
        return None
    return text if _printable(text) else None


DECODERS = (('base64', BASE64, _decode_base64),
            ('percent', PERCENT, _decode_percent),
            ('json', JSON_ESCAPE, _decode_json))


def _candidates(text):
    found = []
    for encoding, pattern, decode in DECODERS:
        for match in pattern.finditer(text):
            found.append((match.start(), match.end(), encoding, decode))
    return sorted(found)[:MAX_CANDIDATES]


def inspect_encoded(text, scan, size_cap=DEFAULT_SIZE_CAP, max_depth=DEFAULT_MAX_DEPTH):
    """Return hits found inside encoded candidates, with spans in the original text.

    `scan(text)` returns recognised entities with start, end, entity_type, category,
    confidence and severity, the same shape `scan_patterns` produces.
    """
    if not isinstance(text, str) or not text:
        return []
    if len(text) > size_cap:
        return []
    hits, seen = [], set()
    for start, end, encoding, decode in _candidates(text):
        if (start, end) in seen:
            continue
        seen.add((start, end))
        decoded = decode(text[start:end])
        if decoded is None:
            continue
        for depth in range(1, max_depth + 1):
            inner = scan(decoded)
            if inner:
                for row in inner:
                    hits.append({
                        'entity_type': row['entity_type'],
                        'category': row.get('category', 'PII'),
                        'start': start,
                        'end': end,
                        'text': text[start:end],
                        'confidence': row.get('confidence', 0.8),
                        'severity': row.get('severity', 'HIGH'),
                        'encoding': encoding,
                        'decode_depth': depth,
                        'decoded_value': row['text'],
                    })
                break
            if depth == max_depth:
                break
            nested = _candidates(decoded)
            if not nested:
                break
            decoded = decode(decoded[nested[0][0]:nested[0][1]]) or ''
            if not decoded:
                break
    return hits
