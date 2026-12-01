import unittest
from dlp.arabic_ner import token_window_ranges


class NerWindowTests(unittest.TestCase):
    def test_windows_cover_the_tail_and_bound_each_model_input(self):
        for length in [0, 1, 254, 255, 606, 20000]:
            ranges = list(token_window_ranges(length))
            covered = {i for start, end in ranges for i in range(start, end)}
            self.assertEqual(covered, set(range(length)))
            self.assertTrue(all(end - start <= 254 for start, end in ranges))

    def test_window_exhaustion_fails_instead_of_returning_a_partial_inspection(self):
        with self.assertRaises(ValueError): list(token_window_ranges(1000, limit=2))
        with self.assertRaises(ValueError): list(token_window_ranges(100, width=48, overlap=48))


if __name__ == '__main__': unittest.main()
