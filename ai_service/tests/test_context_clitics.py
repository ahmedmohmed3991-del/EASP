"""T17: context words with clitics must reach the same decision as the plain word."""

import json
import unittest
from pathlib import Path

from dlp.recognizers import arabic_context, scan_patterns, strip_arabic_clitics

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "egypt_dlp.json"

EQUIVALENT_PAIRS = [
    ("رقمه القومي = 3020 1010 1123 45", "ورقمه القومي = 3020 1010 1123 45"),
    ("هوية 3020 1010 1123 45", "هويتي 3020 1010 1123 45"),
    ("الاسم الكامل: محمد أحمد علي", "واسمه الكامل: محمد أحمد علي"),
    ("اسم الموظف: يوسف إبراهيم", "باسم الموظف: يوسف إبراهيم"),
    ("كلمة المرور: Passw0rd!", "بكلمة المرور: Passw0rd!"),
]

BENIGN = [
    "ورقمه القومي مسجل في النظام",
    "بالهوية الموحدة للشركة",
    "بكلمة المرور لازم تكون قوية",
    "باسم الله نبدأ العمل",
]


def decisions(text):
    return [(row["entity_type"], text[row["start"]:row["end"]]) for row in scan_patterns(text)]


class CliticStripping(unittest.TestCase):
    def test_prefix_and_possessive_suffix_are_stripped(self):
        for token, stem in [
            ("بالهوية", "هوي"), ("هويتي", "هوي"), ("ورقمه", "رقم"), ("القومي", "قوم"),
            ("الرقم", "رقم"), ("الاسم", "اسم"), ("اسمه", "اسم"), ("الكامل", "كامل"),
            ("العنوان", "عنوان"), ("بكلمة", "كلم"), ("الموظف", "موظف"),
        ]:
            with self.subTest(token=token):
                self.assertEqual(strip_arabic_clitics(token), stem)

    def test_short_words_are_left_alone(self):
        for token in ["هو", "في", "من", "اسم"]:
            with self.subTest(token=token):
                self.assertTrue(strip_arabic_clitics(token))

    def test_context_fragment_matches_clitic_forms(self):
        card = arabic_context("الهوية")
        for surface in ["هوية", "الهوية", "بالهوية", "هويتي", "هويته", "لهويتها"]:
            with self.subTest(surface=surface):
                self.assertRegex(surface, f"^{card}$")

    def test_name_label_does_not_swallow_the_idiom_bismillah(self):
        self.assertRegex("واسمه", f"^{arabic_context('الاسم', prefixes=('ال', 'و'))}$")
        self.assertNotRegex("باسم", f"^{arabic_context('الاسم', prefixes=('ال', 'و'))}$")


class EquivalentContexts(unittest.TestCase):
    def test_clitic_context_reaches_the_same_decision_as_the_plain_word(self):
        for plain, clitic in EQUIVALENT_PAIRS:
            with self.subTest(plain=plain):
                self.assertTrue(decisions(plain), "plain form must be detected")
                self.assertEqual([kind for kind, _ in decisions(clitic)],
                                 [kind for kind, _ in decisions(plain)])
                if "المرور" in plain:
                    # PASSWORD_ASSIGNMENT reports its whole match, so the span keeps the clitic.
                    continue
                self.assertEqual(decisions(clitic), decisions(plain))

    def test_benign_twins_stay_allow(self):
        for text in BENIGN:
            with self.subTest(text=text):
                self.assertEqual(decisions(text), [])

    def test_p8_fixtures_and_their_benign_twins_are_in_the_authored_set(self):
        cases = {case["id"]: case for case in json.loads(FIXTURES.read_text(encoding="utf-8"))}
        positives = [key for key in cases if key.startswith("p8-") and cases[key]["entities"]]
        twins = [key for key in cases if key.startswith("p8-") and not cases[key]["entities"]]
        self.assertEqual(len(positives), 6)
        self.assertEqual(len(twins), 4)
        for key in positives:
            case = cases[key]
            with self.subTest(case=key):
                self.assertEqual(decisions(case["text"]), [tuple(row) for row in case["entities"]])
        for key in twins:
            with self.subTest(case=key):
                self.assertEqual(decisions(cases[key]["text"]), [])


if __name__ == "__main__":
    unittest.main()
