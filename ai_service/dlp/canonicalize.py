"""Arabic canonicalisation that keeps a character offset map back to the original text.

Recognition needs one code point per visible character so a match can be turned back
into a span of the original string. Folding is therefore done character by character:
every canonical character records the index of the original character it came from,
and a match on the canonical text is mapped back through that map, so redaction still
lands on the characters the user actually typed.
"""

import unicodedata

TATWEEL = "\u0640"
ZERO_WIDTH = frozenset("\u200b\u200c\u200d\u2060\ufeff")
BIDI_CONTROLS = frozenset("\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩"
EXTENDED_ARABIC_INDIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
DIGIT_FOLDING = {**{char: str(index) for index, char in enumerate(ARABIC_INDIC_DIGITS)},
                 **{char: str(index) for index, char in enumerate(EXTENDED_ARABIC_INDIC_DIGITS)}}


def _dropped(char: str) -> bool:
    return char in ZERO_WIDTH or char in BIDI_CONTROLS or char == TATWEEL


def canonicalize(text: str) -> tuple:
    """Return (canonical_text, offsets) where offsets[i] is the original index of canonical_text[i]."""
    if not text or not isinstance(text, str):
        return "", []
    characters = []
    offsets = []
    for index, character in enumerate(text):
        if _dropped(character):
            continue
        for folded in unicodedata.normalize("NFKC", character):
            if _dropped(folded):
                continue
            characters.append(DIGIT_FOLDING.get(folded, folded))
            offsets.append(index)
    return "".join(characters), offsets


def map_span(offsets: list, start: int, end: int, original_length: int) -> tuple:
    """Map a canonical span [start, end) back to the original text."""
    if not offsets or end <= start:
        return 0, 0
    first = offsets[min(start, len(offsets) - 1)]
    last = offsets[min(end - 1, len(offsets) - 1)]
    return first, min(last + 1, original_length)
