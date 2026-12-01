import unittest
from dlp.recognizers import scan_patterns, egyptian_id_candidate


class RegionalTests(unittest.TestCase):
    def test_structural_id_candidates_reject_impossible_dates_and_invalid_regions(self):
        self.assertTrue(egyptian_id_candidate('29901010112345'))
        self.assertTrue(egyptian_id_candidate('٢٩٩٠١٠١٠١١٢٣٤٥'))
        for value in ['29902300112345', '29901019912345', '49901010112345', '29901010100005']:
            self.assertFalse(egyptian_id_candidate(value))

    def test_arabizi_context_and_unicode_offsets(self):
        text = '🔒 esmi: Ahmed Hassan'
        rows = [e for e in scan_patterns(text) if e['entity_type'] == 'ARABIZI_PERSON_NAME']
        self.assertEqual(len(rows), 1)
        self.assertEqual(text[rows[0]['start']:rows[0]['end']], 'Ahmed Hassan')
        for text in ['3enwani: 12 share3 Tahrir', 'kelmet el ser: SyntheticOnly123']:
            self.assertTrue(scan_patterns(text))
        self.assertEqual(scan_patterns('momken telakhas el meeting?'), [])


if __name__ == '__main__':
    unittest.main()
