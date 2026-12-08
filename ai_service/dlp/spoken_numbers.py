"""Spoken number normalisation for the transcript path.

Egyptian colloquial and Modern Standard Arabic number words become digits before the recogniser
runs. The typed path is not touched: the only call site is the transcription handler.
"""

import re

_UNITS = {
    'صفر': 0, 'واحد': 1, 'واحدة': 1, 'واحده': 1, 'اتنين': 2, 'إتنين': 2, 'اثنين': 2, 'تنين': 2,
    'تلاتة': 3, 'تلاته': 3, 'ثلاثة': 3, 'ثلاثه': 3, 'تلات': 3, 'ثلاث': 3,
    'اربعة': 4, 'أربعة': 4, 'اربعه': 4, 'أربعه': 4, 'اربع': 4, 'أربع': 4,
    'خمسة': 5, 'خمسه': 5, 'خمس': 5, 'ستة': 6, 'سته': 6, 'ست': 6,
    'سبعة': 7, 'سبعه': 7, 'سبع': 7, 'تمانية': 8, 'تمانيه': 8, 'ثمانية': 8, 'ثمانيه': 8, 'تمن': 8,
    'تسعة': 9, 'تسعه': 9, 'تسع': 9, 'عشرة': 10, 'عشره': 10, 'عشر': 10,
}

_TEENS = {
    'حداشر': 11, 'احداشر': 11, 'أحداشر': 11, 'اتناشر': 12, 'إتناشر': 12, 'اثناشر': 12,
    'تلاتاشر': 13, 'ثلاثتاشر': 13, 'اربعتاشر': 14, 'أربعتاشر': 14, 'خمستاشر': 15, 'خمسطاشر': 15,
    'ستاشر': 16, 'سبعتاشر': 17, 'تمنتاشر': 18, 'ثمانتاشر': 18, 'تسعتاشر': 19,
}

_TENS = {
    'عشرين': 20, 'عشرون': 20, 'تلاتين': 30, 'ثلاثين': 30, 'ثلاثون': 30, 'اربعين': 40, 'أربعين': 40,
    'خمسين': 50, 'خمسون': 50, 'ستين': 60, 'ستون': 60, 'سبعين': 70, 'سبعون': 70,
    'تمانين': 80, 'ثمانين': 80, 'تسعين': 90, 'تسعون': 90,
}

_HUNDREDS = {
    'مية': 100, 'ميه': 100, 'مائة': 100, 'مئة': 100, 'ميتين': 200, 'مئتين': 200,
    'تلتمية': 300, 'تلتميه': 300, 'ثلاثمية': 300, 'ربعمية': 400, 'ربعميه': 400, 'أربعمية': 400,
    'خمسمية': 500, 'خمسميه': 500, 'خمسمائة': 500, 'ستمية': 600, 'ستميه': 600,
    'سبعمية': 700, 'سبعميه': 700, 'تمنمية': 800, 'تمنميه': 800, 'ثمانمائة': 800,
    'تسعمية': 900, 'تسعميه': 900, 'تسعمائة': 900,
}

_THOUSANDS = {
    'الف': 1000, 'ألف': 1000, 'الفين': 2000, 'ألفين': 2000, 'تلاتاف': 3000, 'اربعتاف': 4000,
    'خمستاف': 5000, 'ستاف': 6000, 'سبعتاف': 7000, 'تمنتاف': 8000, 'تسعتاف': 9000,
}

_WORD_VALUES = {**_UNITS, **_TEENS, **_TENS, **_HUNDREDS, **_THOUSANDS}

_DIACRITICS = re.compile('[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]')
_TOKEN = re.compile(r"[^\s،,.!?؛:()\[\]\"'«»/\\]+")
_DIGITS = re.compile(r'^\d+$')


def _clean(word):
    return _DIACRITICS.sub('', word).replace('\u0640', '').strip('ـ')


def _token_value(token):
    """Return (value, joined_by_waaw) for a spoken number token, or None when it is not one."""
    cleaned = _clean(token)
    if cleaned.startswith('و') and len(cleaned) > 2 and cleaned[1:] in _WORD_VALUES:
        return _WORD_VALUES[cleaned[1:]], True
    if cleaned in _WORD_VALUES:
        return _WORD_VALUES[cleaned], False
    return None


def _emit(run):
    """Turn one run of number words into its digits: a digit run concatenates, anything else sums."""
    values = [value for value, _ in run]
    if len(values) > 1 and all(value < 10 for value in values) and not any(joined for _, joined in run):
        return ''.join(str(value) for value in values)
    return str(sum(values))


def normalise_spoken_numbers(text):
    """Replace spoken number words with digits and join runs of single digits into one number."""
    if not text:
        return text
    tokens = _TOKEN.findall(text)
    if not tokens:
        return text

    out, run = [], []

    def flush():
        if run:
            out.append(_emit(run))
            run.clear()

    for token in tokens:
        if _DIGITS.match(token):
            flush()
            out.append(token)
            continue
        found = _token_value(token)
        if found is None:
            flush()
            out.append(token)
            continue
        run.append(found)
    flush()
    return ' '.join(out)


def normalise_transcript(text):
    """Entry point for the transcript path."""
    return normalise_spoken_numbers(text)
