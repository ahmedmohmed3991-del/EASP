"""
EASP DLP Recognizers - Phase 3 (T-P03-018 / T-P03-020)
Comprehensive regex-based and structured pattern recognizers for:
- API keys (OpenAI, GitHub, AWS, HuggingFace, Slack, Generic Bearer)
- Financial secrets (Credit Cards with Luhn check, IBANs)
- Personal Identifiable Information (Emails, Phone numbers, IPv4/IPv6, SSNs)
"""

import re
from datetime import date
from typing import List, Dict, Any

# One code point per digit: retain exact offsets in the original Unicode text.
DIGIT_TRANSLATION = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
from dlp.dotless import dotless_literal

ARABIC_WORD = r'[\u0621-\u063A\u0641-\u064A][\u0621-\u063A\u0641-\u064A\u064B-\u065F\u0670\u0640]*'

# Arabic context words arrive with clitics attached: بالهوية, ورقمه القومي, هويتي.
# Strip the prefix and the possessive suffix before comparing a token to a context word
# so an equivalent sentence gets the same decision. Value spans are never touched.
ARABIC_CLITIC_PREFIXES = ('وبال', 'وكال', 'وفال', 'بال', 'وال', 'كال', 'فال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك')
ARABIC_POSSESSIVE_SUFFIXES = ('هما', 'هم', 'هن', 'كما', 'كم', 'كن', 'ها', 'نا', 'ه', 'ك', 'ي')
ARABIC_STEM_ENDINGS = 'ةهت'
# The conjunction و and ف may attach to a name label ("واسمه الكامل"); the prepositions
# ب/ل/ك may not, because "باسم" is ordinary Arabic ("in the name of") and would match.
NAME_LABEL_PREFIXES = ('وبال', 'بال', 'وال', 'كال', 'فال', 'لل', 'ال', 'و', 'ف')


def _clitic_alternation(values) -> str:
    return '(?:' + '|'.join(sorted(values, key=len, reverse=True)) + ')?'


def strip_arabic_clitics(token: str) -> str:
    """Return the context-word stem of an Arabic token: بالهوية -> هوي, ورقمه -> رقم."""
    word = token.strip()
    for _ in range(3):
        candidate = word
        for prefix in ARABIC_CLITIC_PREFIXES:
            remaining = len(word) - len(prefix)
            if word.startswith(prefix) and remaining >= (3 if len(prefix) > 1 else 4):
                candidate = word[len(prefix):]
                break
        if candidate == word:
            for suffix in ARABIC_POSSESSIVE_SUFFIXES:
                if word.endswith(suffix) and len(word) - len(suffix) >= 3:
                    candidate = word[:-len(suffix)]
                    break
        if candidate == word:
            break
        word = candidate
    if len(word) > 3 and word[-1] in ARABIC_STEM_ENDINGS:
        word = word[:-1]
    return word


def arabic_context(word: str, prefixes=None, suffixes=None, dots=True) -> str:
    """Regex fragment matching one context word with a clitic prefix and possessive suffix.

    dots=True lets the context word match when its dots were dropped: ب ت ث ن ي may be written
    as one another or as ٮ and ى. Only the context word is folded; the value after it is not.
    """
    stem = strip_arabic_clitics(word)
    if not stem:
        return dotless_literal(word) if dots else re.escape(word)
    prefix = _clitic_alternation(ARABIC_CLITIC_PREFIXES if prefixes is None else prefixes)
    suffix = _clitic_alternation(ARABIC_POSSESSIVE_SUFFIXES if suffixes is None else suffixes)
    body = dotless_literal(stem) if dots else re.escape(stem)
    return f'{prefix}{body}(?:[{ARABIC_STEM_ENDINGS}])?{suffix}'


# Context words used by the Arabic recognizers, each tolerant of clitics.
CTX_NAME = arabic_context('الاسم', prefixes=NAME_LABEL_PREFIXES)
CTX_NAME_FULL = arabic_context('الكامل')
CTX_NAME_SHORT = arabic_context('اسم')
CTX_CUSTOMER = arabic_context('العميل')
CTX_EMPLOYEE = arabic_context('الموظف')
CTX_PATIENT = arabic_context('المريض')
CTX_ID_NUMBER = arabic_context('الرقم')
CTX_ID_NATIONAL = arabic_context('القومي')
CTX_ID_CARD = arabic_context('الهوية')
CTX_LIVES = arabic_context('يسكن')
CTX_RESIDES = arabic_context('يقيم')
CTX_ADDRESS = arabic_context('عنوان')
CTX_PASSWORD = arabic_context('كلمة')
CTX_PASSWORD_WORD = arabic_context('المرور')
CTX_SECRET_WORD = arabic_context('السر')


def egyptian_mobile_valid(value: str) -> bool:
    digits = re.sub(r'\D', '', value.translate(DIGIT_TRANSLATION))
    if digits.startswith('0020'):
        digits = digits[4:]
    elif digits.startswith('20'):
        digits = digits[2:]
    elif digits.startswith('0'):
        digits = digits[1:]
    return len(digits) == 10 and digits[:2] in {'10', '11', '12', '15'}


def egyptian_id_candidate(value: str) -> bool:
    """Structural privacy candidate, not proof of a valid or issued identity."""
    digits = re.sub(r'\D', '', value.translate(DIGIT_TRANSLATION))
    if len(digits) != 14 or digits[0] not in '23':
        return False
    if digits[7:9] not in {'01', '02', '03', '04', '11', '12', '13', '14', '15', '16', '17', '18', '19', '21', '22', '23', '24', '25', '26', '27', '28', '29', '31', '32', '33', '34', '35', '88'}:
        return False
    try:
        born = date((1900 if digits[0] == '2' else 2000) + int(digits[1:3]), int(digits[3:5]), int(digits[5:7]))
        return born <= date.today() and digits[9:13] != '0000'
    except ValueError:
        return False


def luhn_checksum_valid(number_str: str) -> bool:
    """Validates credit card numbers using Luhn algorithm."""
    digits = [int(d) for d in re.sub(r"\D", "", number_str)]
    if len(digits) < 13 or len(digits) > 19:
        return False
    checksum = 0
    reverse_digits = digits[::-1]
    for idx, d in enumerate(reverse_digits):
        if idx % 2 == 1:
            doubled = d * 2
            checksum += doubled - 9 if doubled > 9 else doubled
        else:
            checksum += d
    return checksum % 10 == 0


def iban_valid(value: str) -> bool:
    compact = re.sub(r"\s", "", value).upper()
    if not 15 <= len(compact) <= 34:
        return False
    rearranged = compact[4:] + compact[:4]
    numeric = "".join(str(ord(c) - 55) if c.isalpha() else c for c in rearranged)
    return numeric.isdigit() and int(numeric) % 97 == 1


RECOGNIZER_PATTERNS = [
    # 1. High-Sensitivity Credentials & API Keys
    {
        "type": "OPENAI_API_KEY",
        "category": "CREDENTIAL",
        "regex": re.compile(r"\b(sk-[a-zA-Z0-9_-]{20,}|sk-proj-[a-zA-Z0-9_-]{20,})\b"),
        "score": 0.98,
        "severity": "CRITICAL"
    },
    {
        "type": "GITHUB_TOKEN",
        "category": "CREDENTIAL",
        "regex": re.compile(r"\b(ghp_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{50,})\b"),
        "score": 0.98,
        "severity": "CRITICAL"
    },
    {
        "type": "AWS_ACCESS_KEY",
        "category": "CREDENTIAL",
        "regex": re.compile(r"\b(AKIA[0-9A-Z]{16})\b"),
        "score": 0.95,
        "severity": "CRITICAL"
    },
    {
        "type": "GENERIC_BEARER_TOKEN",
        "category": "CREDENTIAL",
        "regex": re.compile(r"(?i)\bbearer\s+([A-Za-z0-9_\-\.]{24,})\b"),
        "score": 0.92,
        "severity": "HIGH"
    },
    {
        "type": "PRIVATE_KEY_HEADER",
        "category": "CREDENTIAL",
        "regex": re.compile(r"-----BEGIN (?P<kind>(?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY)-----[\s\S]*?(?:-----END (?P=kind)-----|\Z)"),
        "score": 1.00,
        "severity": "CRITICAL"
    },

    # 2. Financial Identifiers
    {
        "type": "CREDIT_CARD",
        "category": "FINANCIAL",
        "regex": re.compile(r"(?<!\d)(?:[0-9][ -]?){12,18}[0-9](?![ -]?\d)"),
        "score": 0.90,
        "severity": "HIGH",
        "validator": luhn_checksum_valid
    },
    {
        "type": "IBAN_CODE",
        "category": "FINANCIAL",
        "regex": re.compile(r"\b[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}\b"),
        "score": 0.88,
        "severity": "HIGH",
        "validator": iban_valid
    },

    # 3. Personal Identifiable Information (PII)
    {
        "type": "EMAIL_ADDRESS",
        "category": "PII",
        "regex": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
        "score": 0.85,
        "severity": "MEDIUM"
    },
    {
        "type": "PHONE_NUMBER",
        "category": "PII",
        "regex": re.compile(r"\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b"),
        "score": 0.80,
        "severity": "MEDIUM"
    },
    {
        "type": "IPV4_ADDRESS",
        "category": "NETWORK",
        "regex": re.compile(r"\b(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b"),
        "score": 0.75,
        "severity": "LOW"
    },
    {
        "type": "US_SSN",
        "category": "PII",
        "regex": re.compile(r"\b(?!000|666|9\d{2})\d{3}[- ](?!00)\d{2}[- ](?!0000)\d{4}\b"),
        "score": 0.90,
        "severity": "HIGH"
    }
]

# Context-bound assignments; do not treat the standalone word 'password' as a secret.
RECOGNIZER_PATTERNS.append({
    "type": "PASSWORD_ASSIGNMENT", "category": "CREDENTIAL", "severity": "CRITICAL", "score": 0.95,
    "regex": re.compile(r'''(?i)\b(?:password|passwd|pwd|api[_-]?key|client[_-]?secret|secret[_-]?key)\s*[:=]\s*(?:"[^"\r\n]{4,}"|'[^'\r\n]{4,}'|[^\s,;]{4,})''')
})

# Explicit credential fields and Arabic possessive/code contexts. Keep the value
# span separate and avoid treating discussion of passwords as an actual secret.
RECOGNIZER_PATTERNS.extend([
    {'type': 'JWT_TOKEN', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95,
     # Privacy candidate only: this does not validate JSON, signatures or issuance.
     'regex': re.compile(r'(?<![A-Za-z0-9_.-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])')},
    {'type': 'CREDENTIAL_FIELD', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95, 'group': 'value',
     'regex': re.compile(r'''(?i)(?<!\w)(?:access[_ -]?token|refresh[_ -]?token|otp|pin|verification[_ -]?code)[ \t]*[:=：][ \t]*(?P<value>[A-Za-z0-9_./+*=-]{4,})(?!\w)''')},
    {'type': 'CREDENTIAL_FIELD', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95, 'group': 'value',
     'regex': re.compile(rf'''(?<!\w)(?:{CTX_PASSWORD}[ \t]+(?:{CTX_PASSWORD_WORD}|{CTX_SECRET_WORD}))[ \t]+(?:حقي|الخاصة[ \t]+بي|هي)[ \t]+(?P<value>[A-Za-z0-9_./+*=-]{{4,}})(?!\w)''')},
    {'type': 'CREDENTIAL_FIELD', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95, 'group': 'value',
     # Built by concatenation, not an f-string, so the {4,8} quantifier is a quantifier.
     'regex': re.compile(
         r'(?<!\w)(?:(?:رمز|كود)[ \t]+(?:' + dotless_literal('التحقق') + '|' + dotless_literal('الدخول') + ')'
         r'|(?:الرمز|الرقم)[ \t]+' + dotless_literal('السري') + r'|دخلت[ \t]+الرمز|طالب[ \t]+رمز)'
         r'(?:[ \t]*[:=：][ \t]*|[ \t]+(?:هو[ \t]+)?)(?P<value>[0-9]{4,8})(?![\w])')}
])

# Context is required for names and national IDs: these are privacy candidates,
# not identity verification or general Arabic named-entity recognition.
RECOGNIZER_PATTERNS.extend([
    {
        'type': 'ARABIC_PERSON_NAME', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.80,
        'group': 'value',
        'regex': re.compile(
            rf'''(?i)(?<!\w)(?:{CTX_NAME}(?:[ \t]+{CTX_NAME_FULL})?|{CTX_NAME_SHORT}[ \t]+(?:{CTX_CUSTOMER}|{CTX_EMPLOYEE}|{CTX_PATIENT})|full[ \t]+name|customer[ \t]+name|my[ \t]+name[ \t]+is)(?:[ \t]*[:=：][ \t]*|[ \t]+)["']?(?P<value>{ARABIC_WORD}(?:[ \t]+{ARABIC_WORD}){{1,5}})(?=[ \t]*(?:["',،;؛.\r\n]|$))'''
        )
    },
    {
        'type': 'EGYPT_NATIONAL_ID', 'category': 'PII', 'severity': 'HIGH', 'score': 0.92,
        'group': 'value',
        'regex': re.compile(
            rf'(?i)(?<!\w)(?:{CTX_ID_NUMBER}[ \t]+{CTX_ID_NATIONAL}|{CTX_ID_CARD}|(?:egyptian[ \t]+)?national[ \t]+id(?:[ \t]+number)?)(?:[ \t]*[:=：][ \t]*|[ \t]+)(?P<value>[0-9](?:[ -]?[0-9]){{13}})(?![ -]?[0-9])'
        )
    },
    {
        'type': 'EGYPT_MOBILE_NUMBER', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.90,
        'regex': re.compile(r'(?<![\w+])(?:\+20[ -]?|0020[ -]?|0)1[0125](?:[ -]?[0-9]){8}(?![ -]?[0-9])'),
        'validator': egyptian_mobile_valid
    },
    {
        'type': 'PASSWORD_ASSIGNMENT', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95,
        'regex': re.compile(rf'''(?<!\w)(?:{CTX_PASSWORD}[ \t]+{CTX_PASSWORD_WORD}|{CTX_PASSWORD}[ \t]+{CTX_SECRET_WORD}|مفتاح[ \t]+(?:API|الواجهة))[ \t]*[:=：][ \t]*(?:"[^"\r\n]{{4,}}"|'[^'\r\n]{{4,}}'|[^\s,;،]{{4,}})''', re.IGNORECASE)
    }
])


RECOGNIZER_PATTERNS.append({
    'type': 'ARABIC_ADDRESS', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.85, 'group': 'value',
    'regex': re.compile(rf'(?:(?:{CTX_LIVES}|{CTX_RESIDES})[ \t]+في|{CTX_ADDRESS})[ \t]*[:：=]?[ \t]*(?P<value>[0-9٠-٩۰-۹]{{1,5}}[ \t]+(?:شارع|ش\.)[ \t]+[\u0621-\u064a]+(?:[ \t]+[\u0621-\u064a]+){{0,5}})')
})


RECOGNIZER_PATTERNS.extend([
    {'type': 'EGYPT_NATIONAL_ID', 'category': 'PII', 'severity': 'HIGH', 'score': 0.88,
     'regex': re.compile(r'(?<![\w])(?:[23][0-9]{13})(?![\w])'), 'validator': egyptian_id_candidate},
    {'type': 'ARABIZI_PERSON_NAME', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.80, 'group': 'value',
     'regex': re.compile(r"(?i)(?<!\w)(?:esmi|esmy|esm[ \t]+el[ \t]*(?:3ameel|3amil|mowazaf))[ \t]*[:=][ \t]*(?P<value>[a-z][a-z23789']{1,25}(?:[ \t]+[a-z][a-z23789']{1,25}){1,4})(?=[ \t]*(?:[,;.\r\n]|$))")},
    {'type': 'ARABIZI_ADDRESS', 'category': 'PII', 'severity': 'MEDIUM', 'score': 0.82, 'group': 'value',
     'regex': re.compile(r'(?i)(?<!\w)(?:3enwani|3enwany|el[ \t]*3enwan|address)[ \t]*[:=][ \t]*(?P<value>[0-9]{1,5}[ \t]+(?:share3|shari3|sh\.|street)[ \t]+[a-z0-9]+(?:[ \t]+[a-z0-9]+){0,5})(?=[ \t]*(?:[,;.\r\n]|$))')},
    {'type': 'PASSWORD_ASSIGNMENT', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95,
     'regex': re.compile(r'(?i)(?<!\w)(?:el[ \t]*password|el[ \t]*pass|kelmet[ \t]+el[ \t]*ser)[ \t]*[:=][ \t]*[^\s,;]{4,}')}
])

# Explicit Arabic password labels without punctuation are common in support
# messages. Require a digit/symbol in an ASCII value so ordinary discussion
# such as "كلمة المرور مهمة" is not treated as a disclosed credential.
RECOGNIZER_PATTERNS.extend([
    {'type': 'CREDENTIAL_FIELD', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.95,
     'group': 'value',
     'regex': re.compile(rf'(?<!\w){CTX_PASSWORD}[ \t]+(?:{CTX_PASSWORD_WORD}|{CTX_SECRET_WORD})[ \t]*(?P<value>(?=[A-Za-z0-9_./+*!@#$%=-]*[0-9_./+*!@#$%=-])[A-Za-z0-9_./+*!@#$%=-]{{4,}})(?![\w])')},
    {'type': 'DATABASE_CONNECTION', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.98,
     'regex': re.compile(r'''(?i)\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|mssql|sqlserver)://[^\s/@:]+:[^\s/@]+@[^\s<>"']+''')},
    {'type': 'DATABASE_CONNECTION', 'category': 'CREDENTIAL', 'severity': 'CRITICAL', 'score': 0.98,
     'regex': re.compile(r'(?i)(?<!\w)(?:server|data source|host)[ \t]*=[ \t]*[^;\r\n]{1,255};(?:[ \t]*(?:database|initial catalog|user id|uid|username|port|password|pwd|ssl mode|encrypt|trustservercertificate)[ \t]*=[^;\r\n]{0,256};?){1,12}'),
     'validator': lambda value: bool(re.search(r'(?i)(?:^|;)[ \t]*(?:password|pwd)[ \t]*=[ \t]*[^;\s]', value))}
])



def scan_patterns(text: str) -> List[Dict[str, Any]]:
    """
    Executes all pattern recognizers against the input text.
    Returns matched entity spans with offsets, categories, and confidence scores.
    """
    matches = []
    if not text:
        return matches

    normalized = text.translate(DIGIT_TRANSLATION)
    for pattern_def in RECOGNIZER_PATTERNS:
        for match in pattern_def["regex"].finditer(normalized):
            group = pattern_def.get('group', 0)
            start, end = match.span(group)
            span_text = text[start:end]

            # Run validator if specified
            if "validator" in pattern_def and not pattern_def["validator"](span_text.translate(DIGIT_TRANSLATION)):
                continue

            matches.append({
                "entity_type": pattern_def["type"],
                "category": pattern_def["category"],
                "start": start,
                "end": end,
                "text": span_text,
                "confidence": pattern_def["score"],
                "severity": pattern_def["severity"]
            })

    # Sort spans by start offset
    matches.sort(key=lambda m: m["start"])
    return matches
