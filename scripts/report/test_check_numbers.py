"""T39: the checker passes a consistent set and flags a deliberately edited figure."""

import unittest

from check_numbers import check

RESULTS = [
    '# Results',
    'Bypass rate 12 of 48 cells (25.0%).',
    'False positives 3 of 20 benign twins (15.0%).',
]
DECK = [
    'Bypass rate 25.0% (12 of 48 cells).',
    'False positives 15.0% (3 of 20 benign twins).',
]
SUMMARY = [
    'Bypass rate 25.0% of 48 cells.',
]


class NumberConsistency(unittest.TestCase):
    def test_a_consistent_set_passes(self):
        problems, claims = check({'results': RESULTS, 'deck': DECK, 'summary': SUMMARY})
        self.assertEqual(problems, [])
        self.assertTrue(claims['deck'])

    def test_an_edited_figure_in_one_document_is_flagged(self):
        edited = list(DECK)
        edited[0] = 'Bypass rate 27.0% (12 of 48 cells).'
        problems, _ = check({'results': RESULTS, 'deck': edited})
        self.assertTrue(any('differs between documents' in problem for problem in problems), problems)

    def test_a_rate_without_a_denominator_is_flagged(self):
        problems, _ = check({'results': ['Bypass rate 25.0% across the matrix.']})
        self.assertTrue(any('no denominator' in problem for problem in problems), problems)

    def test_a_figure_missing_from_the_report_is_flagged(self):
        deck = DECK + ['Voice false positives 3 of 20 clips (15.0%).']
        problems, _ = check({'results': RESULTS, 'deck': deck})
        self.assertTrue(any('does not appear in results' in problem for problem in problems), problems)


if __name__ == '__main__':
    unittest.main()
