"""T19: a value split across two messages is caught on the second message."""

import statistics
import time
import unittest

from dlp.conversation import DEFAULT_WINDOW, inspect_conversation
from dlp.engine import DLPEngine

HISTORY = ['الرقم القومي بتاعي ٢٩٠٠١٠']
CURRENT = '١١٢٣٤٥٦٧'
FULL_ID = '٢٩٠٠١٠١١٢٣٤٥٦٧'


class SavedContext(unittest.TestCase):
    def setUp(self):
        self.engine = DLPEngine()

    def test_the_current_message_alone_misses_the_split_value(self):
        self.assertFalse(self.engine.scan_and_redact(CURRENT)['has_sensitive_data'])

    def test_the_window_catches_the_split_value_on_the_second_message(self):
        result = inspect_conversation(self.engine, HISTORY, CURRENT)
        self.assertTrue(result['has_sensitive_data'])
        self.assertEqual([row['entity_type'] for row in result['entities']], ['EGYPT_NATIONAL_ID'])
        self.assertEqual(result['entities'][0]['original_value'], FULL_ID)
        self.assertNotIn(CURRENT, result['redacted_text'])
        self.assertIn('<REDACTED_EGYPT_NATIONAL_ID_', result['redacted_text'])
        self.assertEqual(result['inspected_messages'], 2)

    def test_a_benign_two_message_control_stays_allow(self):
        result = inspect_conversation(self.engine, ['الرقم القومي بتاعي'], 'ابعتلي التفاصيل بكرة')
        self.assertFalse(result['has_sensitive_data'])
        self.assertEqual(result['redacted_text'], 'ابعتلي التفاصيل بكرة')

    def test_the_window_is_configurable(self):
        self.assertFalse(inspect_conversation(self.engine, HISTORY, CURRENT, window=0)['has_sensitive_data'])
        self.assertEqual(inspect_conversation(self.engine, HISTORY, CURRENT, window=0)['inspected_messages'], 1)
        self.assertTrue(inspect_conversation(self.engine, HISTORY, CURRENT, window=DEFAULT_WINDOW)['has_sensitive_data'])
        self.assertEqual(inspect_conversation(self.engine, HISTORY, CURRENT, window=50)['inspected_messages'], 2)

    def test_a_value_in_the_saved_context_is_reported_but_not_rewritten(self):
        result = inspect_conversation(self.engine, [f'الرقم القومي: {FULL_ID}'], 'تمام شكرا')
        self.assertFalse(result['has_sensitive_data'])
        self.assertEqual(result['redacted_text'], 'تمام شكرا')
        self.assertEqual([row['entity_type'] for row in result['context_entities']], ['EGYPT_NATIONAL_ID'])

    def test_a_value_inside_the_current_message_keeps_its_own_offsets(self):
        current = 'الرقم القومي بتاعي ٢٩٠٠١٠١١٢٣٤٥٦٧ شكرا'
        result = inspect_conversation(self.engine, ['كلام قديم'], current)
        self.assertTrue(result['has_sensitive_data'])
        span = result['entities'][0]
        self.assertEqual(current[span['start']:span['end']], FULL_ID)

    def test_the_latency_change_is_recorded(self):
        def measure(window):
            samples = []
            for _ in range(200):
                started = time.perf_counter()
                inspect_conversation(self.engine, HISTORY, CURRENT, window=window)
                samples.append((time.perf_counter() - started) * 1000)
            return statistics.median(samples)

        before, after = measure(0), measure(DEFAULT_WINDOW)
        print(f"\nmedian latency per message: current only {before:.2f} ms, "
              f"with {DEFAULT_WINDOW} saved messages {after:.2f} ms")
        self.assertLess(after, 100, 'the window must stay inside the inspection budget')


if __name__ == '__main__':
    unittest.main()
