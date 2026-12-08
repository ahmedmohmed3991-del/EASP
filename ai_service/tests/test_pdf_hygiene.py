"""T22: the exported PDF keeps no text layer, no incremental update and no identifying metadata."""

import base64
import io
import unittest

from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from pdf_protection import process

MARKER = 'WORKSHOP NOTICE 29001010123456'


def source_pdf():
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4, invariant=1)
    pdf.setTitle('Fictional generated PDF')
    pdf.setAuthor('EASP synthetic fixture')
    pdf.setSubject('Fictional exercise record')
    pdf.setFont('Helvetica', 18)
    pdf.drawString(72, 700, MARKER)
    pdf.save()
    return buffer.getvalue()


def export():
    page_width, page_height = A4
    region = {'page': 1, 'left': 60 / page_width, 'top': (page_height - 715) / page_height,
              'width': 260 / page_width, 'height': 30 / page_height}
    return base64.b64decode(process(source_pdf(), 'export', [region])['pdf'])


class ExportedPdfHygiene(unittest.TestCase):
    def setUp(self):
        self.data = export()

    def test_the_export_has_no_text_layer(self):
        reader = PdfReader(io.BytesIO(self.data), strict=True)
        self.assertTrue(reader.pages)
        for page in reader.pages:
            self.assertEqual(page.extract_text().strip(), '')
        self.assertNotIn(b'WORKSHOP', self.data)

    def test_the_export_has_no_incremental_update_remnant(self):
        self.assertEqual(self.data.count(b'%%EOF'), 1)
        self.assertNotIn(b'/Prev', self.data)
        self.assertNotIn(b'/XRefStm', self.data)

    def test_the_export_carries_no_identifying_metadata(self):
        metadata = PdfReader(io.BytesIO(self.data), strict=True).metadata or {}
        # The producer string is a fixed product constant, not source-derived; every field that
        # could carry the document, its author or its subject must be absent.
        for key in ('/Title', '/Author', '/Subject', '/Creator', '/Keywords'):
            value = str(metadata.get(key, '')).strip()
            self.assertFalse(value, f'{key} must be absent or empty, found {value!r}')
        self.assertEqual(str(metadata.get('/Producer', 'Nuvora raster export')).strip(), 'Nuvora raster export')
        for value in metadata.values():
            self.assertNotIn('EASP synthetic fixture', str(value))
            self.assertNotIn('Fictional exercise record', str(value))


if __name__ == '__main__':
    unittest.main()
