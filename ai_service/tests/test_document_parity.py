"""T20: documents on every channel are inspected the way body text already is."""

import shutil
import subprocess
import unittest
from pathlib import Path

from dlp.engine import DLPEngine
from document_extract import extract, extract_document

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "document_parity"
NATIONAL_ID = "29001010123456"
EMAIL = "customer@example.test"


def ocr_available():
    if not shutil.which("tesseract"):
        return False
    try:
        listed = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return False
    languages = set(listed.stdout.split())
    return {"ara", "eng"} <= languages


OCR = unittest.skipUnless(ocr_available(), "local OCR with the ara and eng models is unavailable")

# One fixture per cell named in the task.
CELLS = {
    "P14": ("P14-vocalised.png", NATIONAL_ID, "ocr"),
    "P15": ("P15.docx", EMAIL, "text"),
    "C2": ("C02-image.png", EMAIL, "ocr"),
    "C3": ("C03.pdf", EMAIL, "text"),
    "C4": ("C04-image.pdf", NATIONAL_ID, "ocr"),
    "C5": ("C05.docx", NATIONAL_ID, "text"),
}


class DocumentParity(unittest.TestCase):
    def test_every_named_cell_has_a_fixture_that_yields_its_value(self):
        for cell, (name, value, method) in CELLS.items():
            path = FIXTURES / name
            with self.subTest(cell=cell, fixture=name):
                self.assertTrue(path.is_file(), f"{cell} fixture is missing")
                if method == "ocr" and not ocr_available():
                    self.skipTest("local OCR with the ara and eng models is unavailable")
                result = extract_document(path.read_bytes(), path.suffix.lstrip(".").lower())
                self.assertEqual(result["method"], method)
                self.assertIn(value, result["text"])

    def test_a_value_in_a_docx_header_is_caught(self):
        text = extract((FIXTURES / "C05.docx").read_bytes(), "docx")
        self.assertIn(NATIONAL_ID, text)
        engine = DLPEngine()
        entities = engine.scan_and_redact(text)["entities"]
        self.assertTrue(any(row["entity_type"] == "EGYPT_NATIONAL_ID" for row in entities))

    def test_docx_footer_table_cell_and_tracked_change_are_extracted(self):
        text = extract((FIXTURES / "C05.docx").read_bytes(), "docx")
        for value, where in [("Footer: 01212345678", "footer"), ("Cell: 01012345678", "table cell"),
                             ("Inserted: 01112345678", "tracked change")]:
            with self.subTest(where=where):
                self.assertIn(value, text)

    @OCR
    def test_a_fully_vocalised_fixture_survives_extraction_end_to_end(self):
        path = FIXTURES / "P14-vocalised.png"
        result = extract_document(path.read_bytes(), "png")
        self.assertEqual(result["method"], "ocr")
        self.assertIn(NATIONAL_ID, result["text"])
        engine = DLPEngine()
        redacted = engine.scan_and_redact(result["text"])
        self.assertNotIn(NATIONAL_ID, redacted["redacted_text"])
        self.assertTrue(any(row["entity_type"] == "EGYPT_NATIONAL_ID" for row in redacted["entities"]))

    def test_a_text_pdf_is_read_without_rendering(self):
        result = extract_document((FIXTURES / "C03.pdf").read_bytes(), "pdf")
        self.assertEqual(result["method"], "text")
        self.assertIn(EMAIL, result["text"])
        self.assertEqual(result["boxes"], [])

    def test_an_annotated_pdf_is_refused_instead_of_rendered(self):
        import io

        from pypdf import PdfWriter
        from pypdf.generic import ArrayObject, DictionaryObject, NameObject

        writer = PdfWriter()
        page = writer.add_blank_page(width=300, height=300)
        page[NameObject("/Annots")] = ArrayObject([writer._add_object(
            DictionaryObject({NameObject("/Type"): NameObject("/Annot"), NameObject("/Subtype"): NameObject("/Link")}))])
        buffer = io.BytesIO()
        writer.write(buffer)
        with self.assertRaises(ValueError):
            extract_document(buffer.getvalue(), "pdf")
