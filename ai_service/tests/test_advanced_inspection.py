import io
import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image, ImageDraw, ImageFont
from document_ocr import extract_ocr, recognize
from dlp.engine import DLPEngine


class AdvancedInspectionTests(unittest.TestCase):
    def test_ocr_geometry_contains_offsets_but_no_original_word_values(self):
        tsv = 'level\tblock_num\tpar_num\tline_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t10\t20\t100\t20\t98\tcustomer@example.com\n'
        with patch('document_ocr.subprocess.run', return_value=subprocess.CompletedProcess([], 0, tsv.encode())):
            text, boxes, info = recognize(Image.new('RGB', (500, 100), 'white'), 1)
        self.assertEqual(text, 'customer@example.com')
        self.assertEqual(text[boxes[0]['start']:boxes[0]['end']], text)
        self.assertNotIn('text', boxes[0]); self.assertEqual(info['confidence'], 98)

    def test_uncertain_ocr_and_large_images_fail_closed(self):
        tsv = 'level\tblock_num\tpar_num\tline_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t10\t10\t20\tsecret\n'
        with patch('document_ocr.subprocess.run', return_value=subprocess.CompletedProcess([], 0, tsv.encode())):
            with self.assertRaises(ValueError): recognize(Image.new('RGB', (100, 100)), 1)
        with self.assertRaises(ValueError): recognize(Image.new('RGB', (4100, 4100)), 1)

    @unittest.skipUnless(os.getenv('ARABIC_NER_PATH'), 'Requires prepared local Arabic model')
    def test_real_arabic_model_detects_names_addresses_and_late_sliding_window(self):
        text = 'أحمد محمد يسكن في ١٢ شارع النصر، القاهرة.'
        result = DLPEngine().scan_and_redact(text)
        types = {e['entity_type'] for e in result['entities']}
        self.assertTrue({'ARABIC_PERSON_NAME', 'ARABIC_ADDRESS', 'ARABIC_LOCATION'} <= types)
        self.assertNotIn('أحمد محمد', result['redacted_text'])
        long_text = ('هذه معلومات عامة عن المشروع. ' * 100) + 'أحمد محمد يعيش في القاهرة.'
        result = DLPEngine().scan_and_redact(long_text)
        self.assertNotIn('أحمد محمد', result['redacted_text'])

    @unittest.skipUnless(os.getenv('EASP_TEST_REAL_OCR'), 'Requires Tesseract Arabic and English')
    def test_real_image_and_scanned_pdf_ocr_protect_email(self):
        font_path = Path('C:/Windows/Fonts/arial.ttf')
        if not font_path.exists(): font_path = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
        image = Image.new('RGB', (1200, 300), 'white')
        ImageDraw.Draw(image).text((50, 70), 'Contact customer@example.com', font=ImageFont.truetype(str(font_path), 48), fill='black')
        for kind, format_name in [('png', 'PNG'), ('pdf', 'PDF')]:
            content = io.BytesIO(); image.save(content, format=format_name)
            output = extract_ocr(content.getvalue(), kind)
            self.assertIn('customer@example.com', output['text'])
            self.assertNotIn('customer@example.com', DLPEngine().scan_and_redact(output['text'])['redacted_text'])
        # Safe synthetic fixtures for live API and UI verification.
        target = Path('../frontend/public/demo-ocr.png')
        image.save(target)


if __name__ == '__main__': unittest.main()
