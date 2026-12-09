"""
EASP Reversible DLP & Redaction Engine - Phase 3 / Phase 4
Identifies sensitive data spans, performs token substitution, and calculates
the DLP sensitivity score for the downstream Risk Engine.
"""

import secrets
from typing import Dict, Any, List
from .recognizers import scan_patterns
from .canonicalize import canonicalize, map_span
from .arabic_ner import ArabicNER
from .encoded import inspect_encoded
from .exact import ExactMatcher


class DLPEngine:
    def __init__(self):
        self.arabic_ner = ArabicNER()
        self.exact = ExactMatcher()

    def scan_and_redact(self, text: str) -> Dict[str, Any]:
        """
        Scans text for sensitive information, generates reversible token mappings,
        and constructs the redacted text representation.
        """
        if not text or not isinstance(text, str):
            return {
                "original_text": text or "",
                "redacted_text": text or "",
                "entities": [],
                "mappings": [],
                "sensitivity_score": 0.0,
                "has_sensitive_data": False
            }

        # Patterns run on the canonical text so folded digits and presentation forms
        # match, then every span is mapped back to the characters the user typed.
        canonical_text, offsets = canonicalize(text)
        raw_matches = []
        for match in scan_patterns(canonical_text) if canonical_text else []:
            start, end = map_span(offsets, match["start"], match["end"], len(text))
            match["start"], match["end"] = start, end
            match["text"] = text[start:end]
            raw_matches.append(match)
        # Registered identifiers match literally, on the same canonical text and with the same
        # mapping back to what the user typed.
        for match in self.exact.scan(canonical_text) if canonical_text else []:
            start, end = map_span(offsets, match["start"], match["end"], len(text))
            match["start"], match["end"] = start, end
            match["text"] = text[start:end]
            raw_matches.append(match)
        raw_matches.extend(self.arabic_ner.scan(text))
        # A value wrapped in base64, percent-encoding or JSON escapes is reported against the
        # encoded span, with the encoding and the decode depth that found it.
        raw_matches.extend(inspect_encoded(text, scan_patterns))

        severity_scores = {
            "CRITICAL": 0.95,
            "HIGH": 0.80,
            "MEDIUM": 0.50,
            "LOW": 0.25
        }

        # Merge each connected overlap: dropping a shorter match can expose its
        # tail, or hide a credential behind a larger PII/NER span. Keep credential
        # classification and the strongest severity across the entire union.
        resolved_matches = []
        def priority(match):
            return (match['category'] == 'CREDENTIAL',
                    severity_scores.get(match['severity'], 0.3),
                    match['end'] - match['start'], match['confidence'])

        for match in sorted(raw_matches, key=lambda m: (m['start'], m['end'])):
            if not resolved_matches or match['start'] >= resolved_matches[-1]['end']:
                resolved_matches.append(dict(match))
                winner_priority = priority(match)
                continue
            previous = resolved_matches[-1]
            start, end = previous['start'], max(previous['end'], match['end'])
            severity = max((previous['severity'], match['severity']),
                           key=lambda value: severity_scores.get(value, 0.3))
            if priority(match) > winner_priority:
                previous.update(match)
                winner_priority = priority(match)
            previous.update(start=start, end=end, text=text[start:end], severity=severity)

        # Construct redacted string and token mappings
        redacted_parts = []
        mappings = []
        last_idx = 0

        max_severity_score = 0.0

        for match in resolved_matches:
            # Append preceding unredacted text
            redacted_parts.append(text[last_idx:match["start"]])

            # Generate unique token
            token_hash = secrets.token_hex(16)
            token_id = f"<REDACTED_{match['entity_type']}_{token_hash}>"

            redacted_parts.append(token_id)
            mappings.append({
                "token_id": token_id,
                "entity_type": match["entity_type"],
                "category": match["category"],
                "original_value": match["text"],
                "start": match["start"],
                "end": match["end"]
            })

            severity_val = severity_scores.get(match["severity"], 0.3)
            if severity_val > max_severity_score:
                max_severity_score = severity_val

            last_idx = match["end"]

        redacted_parts.append(text[last_idx:])
        redacted_text = "".join(redacted_parts)

        # Calculate sensitivity score: bounded in [0.0, 1.0]
        # Base on highest severity found, modulated by number of entities
        count_boost = min(0.15, len(mappings) * 0.03) if mappings else 0.0
        dlp_sensitivity_score = min(1.0, round(max_severity_score + count_boost, 4)) if mappings else 0.0

        return {
            "original_text": text,
            "redacted_text": redacted_text,
            "entities": resolved_matches,
            "mappings": mappings,
            "sensitivity_score": dlp_sensitivity_score,
            "has_sensitive_data": len(mappings) > 0
        }

    def restore_text(self, redacted_text: str, token_map: Dict[str, str]) -> str:
        """
        Restores tokens in redacted text back to their original sensitive values.
        token_map: dictionary of { token_id: original_value }
        """
        if not redacted_text or not token_map:
            return redacted_text

        result = redacted_text
        for token_id, original_val in token_map.items():
            result = result.replace(token_id, original_val)
        return result
