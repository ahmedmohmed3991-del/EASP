"""T34: the deck outline carries the results numbers, stays within 12 to 14 slides, and is checked."""

import unittest

from build_deck import build, check

RESULTS = '''# Results

- Cells that still leaked: 12 of 48 (25.0%), 95% CI 15.2 to 38.2%. Denominator: every scored cell.
- Benign twins flagged: 3 of 20 (15.0%), 95% CI 5.2 to 36.0%. Denominator: the 20 benign twin cells.
'''


class DeckOutline(unittest.TestCase):
    def test_the_outline_is_between_twelve_and_fourteen_slides(self):
        outline = build(RESULTS)
        self.assertEqual(sum(1 for line in outline.splitlines() if line.startswith('## ')), 13)

    def test_the_headline_slides_carry_the_results_numbers_with_denominators(self):
        outline = build(RESULTS)
        self.assertIn('12 of 48 (25.0%)', outline)
        self.assertIn('3 of 20 (15.0%)', outline)

    def test_a_number_that_is_not_in_the_results_is_flagged(self):
        outline = build(RESULTS).replace('12 of 48 (25.0%)', '9 of 48 (18.8%)')
        problems = check(outline, RESULTS)
        self.assertTrue(any('does not appear' in problem for problem in problems), problems)

    def test_a_consistent_outline_passes(self):
        self.assertEqual(check(build(RESULTS), RESULTS), [])


if __name__ == '__main__':
    unittest.main()
