"""Bidi-safe masking: the mask must sit where the value was, with no readable gap."""

import base64
import io
import unittest

import pypdfium2 as pdfium
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from dlp.masking import FSI, PDI, isolate_mask, masked_line, merge_regions, strip_bidi
from pdf_protection import process

VALUE = "29001010123456"
FIRST, SECOND = VALUE[:5], VALUE[5:]
GAP_POINTS = 20


def build_pdf():
    """One value drawn as two pieces a wide gap apart, the way reordering leaves it."""
    page_width, page_height = A4
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setFont("Helvetica", 22)
    first_width = pdf.stringWidth(FIRST, "Helvetica", 22)
    pdf.drawString(72, 700, FIRST)
    pdf.drawString(72 + first_width + GAP_POINTS, 700, SECOND)
    pdf.save()
    boxes = []
    for left, width in ((72, first_width),
                        (72 + first_width + GAP_POINTS, pdf.stringWidth(SECOND, "Helvetica", 22))):
        boxes.append({"page": 1, "group": "value-1",
                      "left": left / page_width, "top": (page_height - 700 - 26) / page_height,
                      "width": width / page_width, "height": 30 / page_height})
    return buffer.getvalue(), boxes


class MaskingTests(unittest.TestCase):
    def test_isolate_mask_wraps_and_removes_inner_controls(self):
        self.assertEqual(isolate_mask("MASK"), FSI + "MASK" + PDI)
        self.assertEqual(isolate_mask("\u200fM\u200eAS\u200dK\u2069"), FSI + "MASK" + PDI)
        self.assertEqual(isolate_mask(isolate_mask("MASK")), FSI + "MASK" + PDI)
        self.assertEqual(strip_bidi("\u2068ab\u2069"), "ab")

    def test_masked_line_puts_the_mask_exactly_where_the_value_was(self):
        text = "الرقم القومي بتاعي ٢٩٠٠١٠١٠١٢٣٤٥٦ شكرا"
        start = text.index("٢٩٠٠١٠١٠١٢٣٤٥٦")
        masked = masked_line(text, [(start, start + 14, "<MASK>")])
        self.assertEqual(strip_bidi(masked), text[:start] + "<MASK>" + text[start + 14:])
        self.assertIn(FSI + "<MASK>" + PDI, masked)
        self.assertNotIn("\u2068", strip_bidi(masked))

    def test_masked_line_rejects_overlapping_or_out_of_range_spans(self):
        with self.assertRaises(ValueError):
            masked_line("abcdef", [(0, 3, "x"), (2, 4, "y")])
        with self.assertRaises(ValueError):
            masked_line("abcdef", [(4, 99, "x")])

    def test_merge_regions_unions_one_value_split_across_boxes(self):
        boxes = [
            {"page": 1, "group": 1, "left": 0.10, "top": 0.20, "width": 0.10, "height": 0.02},
            {"page": 1, "group": 1, "left": 0.40, "top": 0.20, "width": 0.12, "height": 0.02},
        ]
        merged = merge_regions(boxes)
        self.assertEqual(len(merged), 1)
        self.assertAlmostEqual(merged[0]["left"], 0.10)
        self.assertAlmostEqual(merged[0]["left"] + merged[0]["width"], 0.52)

    def test_merge_regions_keeps_unrelated_boxes_apart(self):
        boxes = [
            {"page": 1, "left": 0.10, "top": 0.20, "width": 0.10, "height": 0.02},
            {"page": 1, "left": 0.40, "top": 0.20, "width": 0.10, "height": 0.02},
            {"page": 1, "group": 1, "left": 0.10, "top": 0.40, "width": 0.10, "height": 0.02},
            {"page": 1, "group": 1, "left": 0.10, "top": 0.60, "width": 0.10, "height": 0.02},
        ]
        self.assertEqual(len(merge_regions(boxes)), 4)

    def test_pdf_export_masks_the_whole_value_and_leaves_no_text_layer(self):
        content, boxes = build_pdf()
        data = base64.b64decode(process(content, "export", boxes)["pdf"])
        reader = PdfReader(io.BytesIO(data), strict=True)
        self.assertFalse(any(page.extract_text().strip() for page in reader.pages))

        document = pdfium.PdfDocument(data)
        try:
            bitmap = document[0].render(scale=2)
            try:
                image = bitmap.to_pil().convert("RGB")
            finally:
                bitmap.close()
        finally:
            document.close()
        left = int(boxes[0]["left"] * image.width) + 4
        right = int((boxes[1]["left"] + boxes[1]["width"]) * image.width) - 4
        middle = int(((boxes[0]["left"] + boxes[0]["width"] + boxes[1]["left"]) / 2) * image.width)
        y = int((boxes[0]["top"] + boxes[0]["height"] / 2) * image.height)
        for x in (left, middle, right):
            self.assertLess(max(image.getpixel((x, y))), 40, f"pixel at {x} must be masked")
        image.close()


if __name__ == "__main__":
    unittest.main()
