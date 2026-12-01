import unittest

from dlp.engine import DLPEngine


class CredentialContextTests(unittest.TestCase):
    def test_direct_arabic_password_fields_keep_offsets_without_colon(self):
        engine = DLPEngine()
        for text, value in [('😀 كلمة المرور SyntheticOnly*1929 رفضها النظام', 'SyntheticOnly*1929'),
                            ('كلمه المرورDemoOnly!1929', 'DemoOnly!1929'),
                            ('كلمة السر ١٩٢٩ لا تعمل', '١٩٢٩')]:
            with self.subTest(text=text):
                result = engine.scan_and_redact(text)
                self.assertNotIn(value, result['redacted_text'])
                entity = next(e for e in result['entities'] if e['category'] == 'CREDENTIAL')
                self.assertEqual(text[entity['start']:entity['end']], value)
                self.assertIn(value, [m['original_value'] for m in result['mappings']])
        for text in ['كلمة المرور مهمة للحماية', 'كلمة السر security مهمة',
                     'اشرح كلمة المرور وطريقة تغييرها', 'كلمات المرور DemoOnly123']:
            self.assertFalse(any(e['category'] == 'CREDENTIAL' for e in engine.scan_and_redact(text)['entities']))

    def test_database_connections_with_password_are_fully_masked_and_restorable(self):
        engine = DLPEngine()
        connections = ['postgresql://demo:DemoOnly1929@db.example.test:5432/example',
                       'mongodb+srv://demo:DemoOnly1929@db.example.test/example?retryWrites=true',
                       'redis://demo:DemoOnly1929@cache.example.test:6379/0',
                       'Server=db.example.test;Database=example;User Id=demo;Password=DemoOnly1929;',
                       'Host=db.example.test;Port=5432;Database=example;Username=demo;Pwd=DemoOnly1929;']
        for connection in connections:
            with self.subTest(connection=connection):
                text = '🔒 إعداد: ' + connection + '\nنهاية المثال'
                result = engine.scan_and_redact(text)
                self.assertNotIn('DemoOnly1929', result['redacted_text'])
                self.assertEqual(result['entities'][0]['entity_type'], 'DATABASE_CONNECTION')
                self.assertEqual(result['entities'][0]['category'], 'CREDENTIAL')
                self.assertEqual(result['mappings'][0]['original_value'], connection)
                self.assertIn('نهاية المثال', result['redacted_text'])
                self.assertEqual(engine.restore_text(result['redacted_text'],
                                 {m['token_id']: m['original_value'] for m in result['mappings']}), text)
        for text in ['postgresql://db.example.test/example', 'redis://cache.example.test:6379/0',
                     'https://example.test:443/help', 'Server=db.example.test;Database=example;',
                     'Server=db.example.test;Database=example;Password=;']:
            self.assertFalse(any(e['entity_type'] == 'DATABASE_CONNECTION' for e in engine.scan_and_redact(text)['entities']))


if __name__ == '__main__':
    unittest.main()
