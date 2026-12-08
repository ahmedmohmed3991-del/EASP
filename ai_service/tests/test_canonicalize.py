"""Property tests for Arabic canonicalisation and its offset map."""

import random
import unittest

from dlp.canonicalize import (ARABIC_INDIC_DIGITS, BIDI_CONTROLS, EXTENDED_ARABIC_INDIC_DIGITS,
                              TATWEEL, ZERO_WIDTH, canonicalize, map_span)
from dlp.engine import DLPEngine

LETTERS = "ابتثجحخدذرزسشصضطظعغفقكلمنهويأإآةى"
DIGITS = ARABIC_INDIC_DIGITS + EXTENDED_ARABIC_INDIC_DIGITS + "0123456789"
NOISE = TATWEEL + "".join(sorted(ZERO_WIDTH)) + "".join(sorted(BIDI_CONTROLS)) + " \t.,:"
ALPHABET = LETTERS + DIGITS + NOISE
DROPPED = ZERO_WIDTH | BIDI_CONTROLS | {TATWEEL}
FOLDED_DIGITS = set(ARABIC_INDIC_DIGITS) | set(EXTENDED_ARABIC_INDIC_DIGITS)


def generated_strings(count=100, seed=7):
    generator = random.Random(seed)
    return ["".join(generator.choice(ALPHABET) for _ in range(generator.randint(0, 40)))
            for _ in range(count)]


class CanonicalizeTests(unittest.TestCase):
    def test_one_hundred_generated_strings_keep_length_and_offsets(self):
        for original in generated_strings():
            canonical, offsets = canonicalize(original)
            self.assertEqual(len(canonical), len(offsets))
            self.assertLessEqual(len(canonical), len(original))
            previous = -1
            for index, source in enumerate(offsets):
                self.assertGreaterEqual(source, previous)
                self.assertLess(source, len(original))
                previous = source
                character = canonical[index]
                self.assertNotIn(character, DROPPED)
                self.assertNotIn(character, FOLDED_DIGITS)
                # The original character at this offset is what produced this character.
                self.assertIn(character, canonicalize(original[source])[0])
                # And the single-character span maps straight back to it.
                start, end = map_span(offsets, index, index + 1, len(original))
                self.assertEqual(start, source)
                self.assertGreaterEqual(end, start + 1)
                self.assertEqual(original[start], original[source])

    def test_digits_fold_to_one_code_point_each(self):
        original = "٢٩٠٠١٠١٠١٢٣٤٥٦"
        canonical, offsets = canonicalize(original)
        self.assertEqual(canonical, "29001010123456")
        self.assertEqual(offsets, list(range(14)))
        self.assertEqual(canonicalize("۱۲۳۴۵۶۷۸۹۰")[0], "1234567890")

    def test_presentation_forms_fold_and_keep_the_source_offset(self):
        canonical, offsets = canonicalize("ﻻ")
        self.assertEqual(canonical, "لا")
        self.assertEqual(offsets, [0, 0])

    def test_tatweel_joiners_and_bidi_controls_are_removed(self):
        original = "الرقم\u200c القومي\u200f ٢٩\u200d٠٠١٠١٠١٢٣٤٥٦\u061c"
        canonical, offsets = canonicalize(original)
        self.assertNotIn("\u200c", canonical)
        self.assertNotIn("\u200f", canonical)
        self.assertNotIn("\u200d", canonical)
        self.assertNotIn("\u061c", canonical)
        self.assertIn("29001010123456", canonical)
        start, end = map_span(offsets, canonical.index("29001010123456"),
                              canonical.index("29001010123456") + 14, len(original))
        self.assertTrue(original[start:end].startswith("٢٩"))
        self.assertEqual(original[start:end].replace("\u200d", ""), "٢٩٠٠١٠١٠١٢٣٤٥٦")

    def test_empty_input_is_safe(self):
        self.assertEqual(canonicalize(""), ("", []))
        self.assertEqual(canonicalize(None), ("", []))
        self.assertEqual(map_span([], 0, 1, 0), (0, 0))

    def test_engine_redacts_an_arabic_indic_national_id(self):
        original = "الرقم القومي بتاعي ٢٩٠٠١٠١٠١٢٣٤٥٦"
        result = DLPEngine().scan_and_redact(original)
        self.assertTrue(result["has_sensitive_data"])
        self.assertEqual(result["original_text"], original)
        self.assertNotIn("٢٩٠٠١٠١٠١٢٣٤٥٦", result["redacted_text"])
        self.assertNotIn("29001010123456", result["redacted_text"])
        mapping = result["mappings"][0]
        self.assertEqual(original[mapping["start"]:mapping["end"]], "٢٩٠٠١٠١٠١٢٣٤٥٦")

    def test_engine_redacts_through_a_joiner_inside_the_value(self):
        original = "الرقم القومي ٢٩٠٠١٠\u200d١٠١٢٣٤٥٦"
        result = DLPEngine().scan_and_redact(original)
        self.assertTrue(result["has_sensitive_data"])
        self.assertNotIn("٢٩٠٠١٠", result["redacted_text"])
        mapping = result["mappings"][0]
        self.assertEqual(original[mapping["start"]:mapping["end"]].replace("\u200d", ""), "٢٩٠٠١٠١٠١٢٣٤٥٦")

    def test_engine_leaves_ordinary_text_alone(self):
        for text in ("رسالة عادية عن جدول الاجتماع", "the workshop starts at ten", ""):
            result = DLPEngine().scan_and_redact(text)
            self.assertFalse(result["has_sensitive_data"], text)
            self.assertEqual(result["redacted_text"], text)


if __name__ == "__main__":
    unittest.main()
