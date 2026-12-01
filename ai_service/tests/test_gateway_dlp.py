import unittest
from unittest.mock import patch
from dlp.engine import DLPEngine


class GatewayDlpTests(unittest.TestCase):
    def setUp(self):
        self.engine = DLPEngine()

    def test_spaced_and_hyphenated_cards_are_fully_redacted(self):
        for card in ['4532015112830366', '4532 0151 1283 0366', '4532-0151-1283-0366']:
            result = self.engine.scan_and_redact(f'Card: {card}')
            self.assertEqual(result['entities'][0]['entity_type'], 'CREDIT_CARD')
            self.assertNotIn(card, result['redacted_text'])
            self.assertNotIn('4532', result['redacted_text'])

    def test_private_key_body_and_truncated_keys_are_fully_redacted(self):
        for suffix in ['\n-----END PRIVATE KEY-----', '']:
            text = '-----BEGIN PRIVATE KEY-----\nDEMO_ONLY_KEY_BODY' + suffix
            result = self.engine.scan_and_redact(text)
            self.assertNotIn('DEMO_ONLY_KEY_BODY', result['redacted_text'])
            self.assertEqual(result['mappings'][0]['original_value'], text)

    def test_password_assignment_and_nested_key_are_one_complete_span(self):
        for text in ['password=DemoOnly_Example123!', 'api_key=sk-proj-' + 'a' * 32]:
            result = self.engine.scan_and_redact(text)
            self.assertEqual(len(result['entities']), 1)
            self.assertEqual(result['mappings'][0]['original_value'], text)
            self.assertEqual(result['entities'][0]['category'], 'CREDENTIAL')

    def test_overlapping_address_cannot_expose_password_tail_or_hide_credentials(self):
        text = '😀 عنواني: 12 شارع النصر كلمة السر=سريجدا'
        result = self.engine.scan_and_redact(text)
        self.assertNotIn('سريجدا', result['redacted_text'])
        self.assertEqual(len(result['entities']), 1)
        entity = result['entities'][0]
        self.assertEqual(entity['category'], 'CREDENTIAL')
        self.assertEqual(entity['severity'], 'CRITICAL')
        self.assertEqual(entity['text'], '12 شارع النصر كلمة السر=سريجدا')
        self.assertEqual(text[entity['start']:entity['end']], entity['text'])
        self.assertGreaterEqual(result['sensitivity_score'], 0.95)
        self.assertEqual(self.engine.restore_text(result['redacted_text'],
                         {m['token_id']: m['original_value'] for m in result['mappings']}), text)

    def test_broad_ner_span_cannot_downgrade_a_nested_credential(self):
        text = 'محمد password=DemoOnly123 النصر'
        ner = dict(entity_type='ARABIC_PERSON_NAME', category='PII', start=0,
                   end=len(text), text=text, confidence=0.99, severity='MEDIUM')
        with patch.object(self.engine.arabic_ner, 'scan', return_value=[ner]):
            result = self.engine.scan_and_redact(text)
        self.assertEqual(len(result['entities']), 1)
        self.assertEqual(result['entities'][0]['category'], 'CREDENTIAL')
        self.assertEqual(result['mappings'][0]['original_value'], text)
        self.assertNotIn('DemoOnly123', result['redacted_text'])

    def test_chained_overlaps_cover_all_spans_and_keep_adjacent_findings_separate(self):
        text = 'abcdefghijklmnop'
        def span(start, end, category='PII'):
            return dict(entity_type='CREDENTIAL_FIELD' if category == 'CREDENTIAL' else 'EMAIL_ADDRESS',
                        category=category, start=start, end=end, text=text[start:end],
                        confidence=0.9, severity='CRITICAL' if category == 'CREDENTIAL' else 'MEDIUM')
        matches = [span(0, 5), span(4, 9, 'CREDENTIAL'), span(8, 13), span(13, 16)]
        with patch('dlp.engine.scan_patterns', return_value=matches), \
                patch.object(self.engine.arabic_ner, 'scan', return_value=[]):
            result = self.engine.scan_and_redact(text)
        self.assertEqual([(e['start'], e['end'], e['category']) for e in result['entities']],
                         [(0, 13, 'CREDENTIAL'), (13, 16, 'PII')])
        self.assertEqual([m['original_value'] for m in result['mappings']], [text[:13], text[13:]])
        self.assertEqual([(m['start'], m['end']) for m in matches], [(0, 5), (4, 9), (8, 13), (13, 16)])

    def test_iban_checksum_and_benign_text(self):
        valid = self.engine.scan_and_redact('IBAN GB82WEST12345698765432')
        self.assertIn('IBAN_CODE', [e['entity_type'] for e in valid['entities']])
        invalid = self.engine.scan_and_redact('IBAN GB00WEST12345698765432')
        self.assertNotIn('IBAN_CODE', [e['entity_type'] for e in invalid['entities']])
        text = 'Explain why password security matters.'
        self.assertEqual(self.engine.scan_and_redact(text)['redacted_text'], text)

    def test_egyptian_numbers_keep_original_unicode_spans(self):
        for mobile in ['01012345678', '+20 10 1234 5678', '0020-15-1234-5678', '٠١٢١٢٣٤٥٦٧٨', '+۲۰ ۱۱ ۱۲۳۴ ۵۶۷۸']:
            text = f'😀 الهاتف: {mobile}'
            result = self.engine.scan_and_redact(text)
            entity = next(e for e in result['entities'] if e['entity_type'] == 'EGYPT_MOBILE_NUMBER')
            self.assertEqual(text[entity['start']:entity['end']], mobile)
            self.assertNotIn(mobile, result['redacted_text'])
        for national_id in ['30201010112345', '٣٠٢٠١٠١٠١١٢٣٤٥', '3020 1010 1123 45']:
            result = self.engine.scan_and_redact(f'الرقم القومي: {national_id}')
            self.assertIn('EGYPT_NATIONAL_ID', [e['entity_type'] for e in result['entities']])
            self.assertNotIn(national_id, result['redacted_text'])

    def test_arabic_name_fields_redact_value_without_field_label(self):
        for label, name in [('الاسم', 'أحمد محمد علي'), ('اسم العميل', 'مريم عبد الرحمن'), ('Full name', 'مُحَمَّد حسن')]:
            text = f'😀 {label}: {name}\nPlease send a greeting.'
            result = self.engine.scan_and_redact(text)
            entity = next(e for e in result['entities'] if e['entity_type'] == 'ARABIC_PERSON_NAME')
            self.assertEqual(text[entity['start']:entity['end']], name)
            self.assertIn(label, result['redacted_text'])
            self.assertNotIn(name, result['redacted_text'])
        for text in ['الاسماء العربية جميلة', 'اشرح طريقة حماية البيانات', 'Order: 12345678901234', 'The word password is not a secret.']:
            self.assertFalse(self.engine.scan_and_redact(text)['has_sensitive_data'])

    def test_arabic_password_values_are_credentials(self):
        text = 'كلمة المرور: DemoOnly_ArabicSecret123!'
        result = self.engine.scan_and_redact(text)
        self.assertEqual(result['entities'][0]['category'], 'CREDENTIAL')
        self.assertNotIn('DemoOnly_ArabicSecret123!', result['redacted_text'])


if __name__ == '__main__':
    unittest.main()
