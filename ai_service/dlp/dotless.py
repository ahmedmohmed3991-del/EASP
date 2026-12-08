"""Dot-insensitive context matching for Arabic.

A writer who drops the dots writes ب ت ث ن ي with the same skeleton, and sometimes with the
dotless forms ٮ and ى. The value itself is never matched this way: only the context word that
introduces it is, so the recogniser still has to see an actual value after the context.
This is a matching strategy with a false-positive budget, not a recovery of the original word.
"""

import re

# Letters whose dots a writer may drop, plus the dotless forms they may be written with.
_DOT_BEARING = 'بتثني'
_DOTLESS_FORMS = '\u066e\u0649'  # ٮ and ى
_CLASS = '[' + _DOT_BEARING + _DOTLESS_FORMS + ']'

ARABIC_WORD = r'[\u0621-\u064a][\u0621-\u064a\u064b-\u065f]*'


def dotless_literal(word):
    """Return a regex that matches the word whether or not its dots were written."""
    return ''.join(_CLASS if char in _DOT_BEARING else re.escape(char) for char in word)


def fold(text):
    """Fold dot-bearing letters to one placeholder so two spellings compare equal."""
    return ''.join('\u066e' if char in _DOT_BEARING or char in _DOTLESS_FORMS else char for char in text)


def same_word(left, right):
    """True when two words differ only in their dots."""
    return fold(left) == fold(right)


NAME_CONTEXTS = ('الاسم', 'الاسم الكامل', 'اسم العميل', 'اسم الموظف', 'اسم المريض')
ID_CONTEXTS = ('الرقم القومي', 'رقم قومي')
PASSWORD_CONTEXTS = ('كلمة المرور', 'كلمة السر')


def _alternation(words):
    return '|'.join(dotless_literal(word) for word in words)


def build_context_patterns():
    """Dotless-tolerant variants of the context-bound recognisers, appended to the main list."""
    return [
        {'type': 'ARABIC_PERSON_NAME', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.80,
         'group': 'value', 'dotless': True,
         'regex': re.compile(
             rf'(?<!\w)(?:{_alternation(NAME_CONTEXTS)})(?:[ \t]*[:=：][ \t]*|[ \t]+)["\']?'
             rf'(?P<value>{ARABIC_WORD}(?:[ \t]+{ARABIC_WORD}){{1,5}})(?=[ \t]*(?:["\',،;؛.\r\n]|$))')},
        {'type': 'EGYPT_NATIONAL_ID', 'category': 'PII', 'severity': 'HIGH', 'score': 0.92,
         'group': 'value', 'dotless': True,
         'regex': re.compile(
             rf'(?<!\w)(?:{_alternation(ID_CONTEXTS)})(?:[ \t]*[:=：][ \t]*|[ \t]+)(?P<value>[0-9](?:[ -]?[0-9]){{13}})(?![ -]?[0-9])')},
        {'type': 'CREDENTIAL_FIELD', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95,
         'group': 'value', 'dotless': True,
         'regex': re.compile(
             rf'(?<!\w)(?:{_alternation(PASSWORD_CONTEXTS)})[ \t]*[:=：]?[ \t]*'
             rf'(?P<value>(?=[A-Za-z0-9_./+*!@#$%=-]*[0-9_./+*!@#$%=-])[A-Za-z0-9_./+*!@#$%=-]{{4,}})(?![\w])')},
    ]
