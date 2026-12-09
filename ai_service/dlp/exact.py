"""Exact data matching: values the organisation registered, matched literally.

Patterns catch shapes. Exact matching catches the organisation's own identifiers, which have no
recognisable shape at all. A value matches only as a whole token, so a registered 0001 never matches
inside 00012. Matching runs on the canonical text, so Arabic-Indic digits and presentation forms
fold to the value the registry holds, and it is case-insensitive without changing offsets.
"""

import json
import os
import re
from pathlib import Path

DEFAULT_REGISTRY = Path(__file__).with_name("exact_identifiers.json")
CATEGORY = "PII"
SEVERITY = "HIGH"
CONFIDENCE = 0.99
_WORD = re.compile(r"\w", re.UNICODE)


def load_registry(path=None):
    """Return [(value, compiled pattern, label)] from the registry file, skipping unusable rows."""
    source = Path(path or os.getenv("EASP_EXACT_IDENTIFIERS") or DEFAULT_REGISTRY)
    try:
        data = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    entries = []
    for row in data.get("identifiers", []) if isinstance(data, dict) else []:
        value = str(row.get("value", "")).strip()
        label = str(row.get("label", "IDENTIFIER")).strip().upper()
        if len(value) < 4 or not re.fullmatch(r"[A-Z0-9_]{1,40}", label):
            continue
        entries.append((value, re.compile(re.escape(value), re.IGNORECASE), label))
    return entries


class ExactMatcher:
    def __init__(self, path=None):
        self.entries = load_registry(path)

    def scan(self, canonical_text):
        matches = []
        if not canonical_text:
            return matches
        for value, pattern, label in self.entries:
            for found in pattern.finditer(canonical_text):
                start, end = found.span()
                before = canonical_text[start - 1] if start else ""
                after = canonical_text[end] if end < len(canonical_text) else ""
                if (before and _WORD.match(before)) or (after and _WORD.match(after)):
                    continue
                matches.append({"entity_type": f"EXACT_{label}", "category": CATEGORY, "start": start, "end": end,
                                "text": canonical_text[start:end], "confidence": CONFIDENCE, "severity": SEVERITY})
        matches.sort(key=lambda match: match["start"])
        return matches
