"""T28: spoken number words become digits on the transcript path, and only there."""

import pathlib
import unittest

from dlp.spoken_numbers import normalise_spoken_numbers, normalise_transcript


class SpokenNumbers(unittest.TestCase):
    def test_the_two_forms_of_fifteen_both_become_15(self):
        self.assertEqual(normalise_spoken_numbers('خمستاشر'), '15')
        self.assertEqual(normalise_spoken_numbers('خمسة عشر'), '15')

    def test_two_and_zero(self):
        self.assertEqual(normalise_spoken_numbers('اتنين'), '2')
        self.assertEqual(normalise_spoken_numbers('اثنين'), '2')
        self.assertEqual(normalise_spoken_numbers('صفر'), '0')

    def test_gendered_forms(self):
        self.assertEqual(normalise_spoken_numbers('واحدة'), '1')
        self.assertEqual(normalise_spoken_numbers('تلاتة'), '3')

    def test_a_sequence_of_spoken_digits_becomes_one_run(self):
        self.assertEqual(normalise_spoken_numbers('اتنين تسعة صفر'), '290')
        self.assertEqual(normalise_spoken_numbers('كلمني على اتنين تسعة صفر واحد'), 'كلمني على 2901')

    def test_compound_numbers_sum(self):
        self.assertEqual(normalise_spoken_numbers('مية وخمسين'), '150')
        self.assertEqual(normalise_spoken_numbers('اتنين وثلاثين'), '32')
        self.assertEqual(normalise_spoken_numbers('الفين'), '2000')

    def test_surrounding_words_are_kept(self):
        self.assertEqual(normalise_spoken_numbers('رقمي خمستاشر لو سمحت'), 'رقمي 15 لو سمحت')

    def test_text_without_numbers_is_unchanged(self):
        sentence = 'ابعتلي التقرير بكرة الصبح'
        self.assertEqual(normalise_spoken_numbers(sentence), sentence)
        self.assertEqual(normalise_spoken_numbers(''), '')

    def test_the_typed_path_does_not_import_this_module(self):
        service = pathlib.Path(__file__).resolve().parents[1]
        typed_callers = [service / 'dlp' / 'engine.py', service / 'dlp' / 'recognizers.py']
        for path in typed_callers:
            self.assertNotIn('spoken_numbers', path.read_text(encoding='utf-8'), f'{path.name} must not call it')
        app = (service / 'app.py').read_text(encoding='utf-8')
        self.assertIn('normalise_transcript', app, 'the transcript handler is the only call site')

    def test_the_transcript_entry_point_matches_the_module(self):
        self.assertEqual(normalise_transcript('خمستاشر'), normalise_spoken_numbers('خمستاشر'))


if __name__ == '__main__':
    unittest.main()
