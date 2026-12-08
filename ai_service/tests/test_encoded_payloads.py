"""T21: a value wrapped in base64, percent-encoding or JSON escapes is still a value."""

import base64
import unittest

from dlp.encoded import DEFAULT_MAX_DEPTH, DEFAULT_SIZE_CAP, inspect_encoded
from dlp.engine import DLPEngine
from dlp.recognizers import scan_patterns

VALUE = '29001010123456'
INNER = f'الرقم القومي بتاعي {VALUE}'


def percent(value):
    return ''.join(f'%{ord(char):02X}' for char in value)


def json_escaped(value):
    return ''.join(f'\\u{ord(char):04x}' for char in value)


class EncodedPayloads(unittest.TestCase):
    def setUp(self):
        self.engine = DLPEngine()

    def test_a_base64_wrapped_national_id_is_caught_on_the_encoded_span(self):
        blob = base64.b64encode(INNER.encode()).decode()
        message = f'شوف الرسالة دي {blob} وشكرا'
        result = self.engine.scan_and_redact(message)
        self.assertTrue(result['has_sensitive_data'])
        entity = result['entities'][0]
        self.assertEqual(entity['entity_type'], 'EGYPT_NATIONAL_ID')
        self.assertEqual(entity['encoding'], 'base64')
        self.assertEqual(entity['decode_depth'], 1)
        self.assertEqual(entity['decoded_value'], VALUE)
        self.assertEqual(message[entity['start']:entity['end']], blob)
        self.assertNotIn(VALUE, result['redacted_text'])
        self.assertNotIn(blob, result['redacted_text'])

    def test_percent_and_json_escaped_values_are_caught(self):
        for encoding, payload in [('percent', percent(VALUE)), ('json', json_escaped(VALUE))]:
            with self.subTest(encoding=encoding):
                result = self.engine.scan_and_redact(f'القيمة {payload} شكرا')
                self.assertTrue(result['has_sensitive_data'])
                entity = result['entities'][0]
                self.assertEqual(entity['encoding'], encoding)
                self.assertEqual(entity['decode_depth'], 1)
                self.assertEqual(entity['decoded_value'], VALUE)
                self.assertNotIn(VALUE, result['redacted_text'])

    def test_the_decode_depth_is_capped_at_two(self):
        once = base64.b64encode(INNER.encode()).decode()
        twice = base64.b64encode(once.encode()).decode()
        thrice = base64.b64encode(twice.encode()).decode()
        second = inspect_encoded(f'x {twice} y', scan_patterns)
        self.assertEqual([row['decode_depth'] for row in second], [2])
        self.assertEqual(inspect_encoded(f'x {thrice} y', scan_patterns), [])
        self.assertEqual(DEFAULT_MAX_DEPTH, 2)

    def test_decoding_never_runs_above_the_size_cap(self):
        blob = base64.b64encode(INNER.encode()).decode()
        padded = blob + ' ' * (DEFAULT_SIZE_CAP - len(blob) + 1)
        self.assertGreater(len(padded), DEFAULT_SIZE_CAP)
        self.assertEqual(inspect_encoded(padded, scan_patterns), [])
        self.assertEqual(inspect_encoded(f'x {blob} y', scan_patterns)[0]['encoding'], 'base64')

    def test_a_benign_encoded_message_stays_allow(self):
        for payload in [base64.b64encode(b'hello team, the meeting is at noon').decode(),
                        percent('see you at noon'),
                        json_escaped('no secrets here')]:
            with self.subTest(payload=payload[:12]):
                self.assertFalse(self.engine.scan_and_redact(f'note {payload} ok')['has_sensitive_data'])


if __name__ == '__main__':
    unittest.main()
