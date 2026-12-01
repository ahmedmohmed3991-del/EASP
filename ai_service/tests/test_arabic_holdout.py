import unittest

from evaluate_arabic_holdout import coverage, digest, select_cases, validate_case


class ArabicHoldoutTests(unittest.TestCase):
    def test_selection_is_disjoint_deterministic_and_keeps_negative_cases(self):
        rows = [{'text': text, 'entities': []} for text in ('حالة أ', 'حالة ب', 'حالة ج', 'حالة د')]
        used = {digest(rows[0]['text'].encode('utf-8'))}
        first = select_cases(rows, set(used), 2, 'test', 23)
        self.assertEqual(first, select_cases(rows, set(used), 2, 'test', 23))
        self.assertNotIn(rows[0]['text'], [r['text'] for r in first])
        used.update(r['source_text_sha256'] for r in first)
        second = select_cases(rows, used, 1, 'development', 24)
        self.assertTrue({r['text'] for r in first}.isdisjoint({r['text'] for r in second}))
        self.assertTrue(all(not r['entities'] for r in first + second))
        with self.assertRaises(ValueError):
            select_cases(rows, used, 10, 'test', 23)

    def test_annotation_validation_rejects_shifted_truncated_and_boolean_offsets(self):
        valid = {'text': '😀 سري', 'entities': [{'start': 2, 'end': 5, 'text': 'سري', 'label': 'password'}]}
        validate_case(valid)
        for change in ({'start': True}, {'end': 99}, {'text': 'خطأ'}, {'start': 3}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate_case({**valid, 'entities': [{**valid['entities'][0], **change}]})

    def test_coverage_requires_the_entire_secret_and_counts_occurrences_by_offset(self):
        expected = [{'start': 0, 'end': 3, 'label': 'password'}, {'start': 4, 'end': 7, 'label': 'password'}]
        partial = coverage('abc abc', expected, [{'start': 0, 'end': 2}, {'start': 4, 'end': 7}])
        self.assertEqual(partial['fully_covered'], 1)
        self.assertEqual(partial['expected'], 2)
        union = coverage('abc abc', expected, [{'start': 0, 'end': 7}])
        self.assertEqual(union['fully_covered'], 2)
        self.assertEqual(union['exact_boundary_matches'], 0)
        self.assertEqual(union['unmatched_detections'], 1)
        negative = coverage('safe', [], [{'start': 0, 'end': 4}])
        self.assertEqual(negative['expected'], 0)
        self.assertEqual(negative['unmatched_detections'], 1)


if __name__ == '__main__':
    unittest.main()
