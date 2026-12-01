import unittest
from dlp.engine import DLPEngine
from evaluate_dlp import evaluate


class DeliveryRepairs(unittest.TestCase):
    def test_jwt_shaped_credentials_are_removed_without_requiring_a_correct_field_label(self):
        token = 'eyJSyntheticHeader123.eyJSyntheticPayload456.signature_synthetic_789'
        result = DLPEngine().scan_and_redact('Expired access value: ' + token + '. Please review.')
        self.assertNotIn(token, result['redacted_text'])
        self.assertTrue(any(e['entity_type'] == 'JWT_TOKEN' and e['category'] == 'CREDENTIAL' for e in result['entities']))
        self.assertFalse(DLPEngine().scan_and_redact('The release version is 1.2.3.')['has_sensitive_data'])

    def test_repeated_sensitive_values_are_scored_at_distinct_occurrences(self):
        result = evaluate([{'id': 'duplicate-email', 'text': 'a@example.test and a@example.test',
                            'entities': [['EMAIL_ADDRESS', 'a@example.test'], ['EMAIL_ADDRESS', 'a@example.test']]}])
        self.assertEqual(result['true_positives'], 2)
        self.assertEqual(result['missed_entities'], 0)
        self.assertEqual(result['false_positives'], 0)

    def test_explicit_credential_values_are_removed_without_consuming_following_prose(self):
        engine = DLPEngine()
        for text, value in [('access_token: SyntheticOnly_A1z9 rest of message', 'SyntheticOnly_A1z9'),
                            ('كلمة السر حقي Muscat*956 وما تنفع؟', 'Muscat*956'),
                            ('دخلت الرمز 7721 ويقول غير صحيح؟', '7721'),
                            ('طالب رمز 0866 ولم يصلني شيء', '0866')]:
            with self.subTest(text=text):
                result = engine.scan_and_redact(text)
                self.assertNotIn(value, result['redacted_text'])
                self.assertTrue(any(e['category'] == 'CREDENTIAL' and e['text'] == value for e in result['entities']))

    def test_password_and_code_discussion_is_not_a_credential_field(self):
        for text in ['كلمة المرور مهمة للحماية', 'رمز المنتج 1234 متوفر',
                     'Explain access token security.', 'OTP is an authentication method.']:
            self.assertFalse(any(e['category'] == 'CREDENTIAL' for e in DLPEngine().scan_and_redact(text)['entities']))


if __name__ == '__main__':
    unittest.main()
