"""Inspect the synthetic exported fixture independently of production OCR thresholds."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from pypdf import PdfReader
import pypdfium2 as pdfium

def raster_only(reader):
    return not any(page.extract_text().strip() or page.get('/Annots') for page in reader.pages)


if __name__ == '__main__':
    data = Path(sys.argv[1]).read_bytes()
    reader = PdfReader(io.BytesIO(data))
    assert raster_only(reader)
    assert 'SOURCE_PRIVATE_METADATA' not in str(reader.metadata)
    assert not reader.trailer['/Root'].get('/Names')
    document = pdfium.PdfDocument(data)
    page = document[0]
    bitmap = page.render(scale=2)
    image = bitmap.to_pil().convert('RGB')
    buffer = io.BytesIO(); image.save(buffer, format='PNG')
    command = [os.getenv('TESSERACT_CMD', 'tesseract'), 'stdin', 'stdout', '-l', 'eng', '--psm', '6']
    if sys.platform == 'win32' and not os.getenv('TESSERACT_CMD'):
        command = ['wsl.exe', '-d', 'Ubuntu', '--'] + command
    result = subprocess.run(command, input=buffer.getvalue(), capture_output=True, timeout=20, check=True)
    text = result.stdout.decode('utf-8')
    assert 'synthetic@example.test' not in text
    assert 'Quarterly' in text
    for region in json.loads(sys.argv[2]):
        x = int((region['left'] + region['width'] / 2) * image.width)
        y = int((region['top'] + region['height'] / 2) * image.height)
        assert max(image.getpixel((x, y))) < 30, 'Masked pixels must contain no source image'
    image.close(); bitmap.close(); page.close(); document.close()
    print('Verified raster masks, absent text layer/metadata and independent OCR')
