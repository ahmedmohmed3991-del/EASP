"""Local Tesseract OCR with bounded rendering and geometry-only word metadata."""
import csv
import io
import os
import subprocess
import sys
from PIL import Image, ImageOps

MAX_PIXELS = 16_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def recognize(image, page_number):
    if image.width * image.height > MAX_PIXELS: raise ValueError('Image resolution too large')
    image = ImageOps.exif_transpose(image).convert('RGB')
    buffer = io.BytesIO(); image.save(buffer, format='PNG')
    command = ['tesseract', 'stdin', 'stdout', '-l', 'ara+eng', '--psm', '6', 'tsv']
    if sys.platform == 'win32' and not os.getenv('TESSERACT_CMD'):
        command = ['wsl.exe', '-d', 'Ubuntu', '--'] + command
    elif os.getenv('TESSERACT_CMD'):
        command[0] = os.environ['TESSERACT_CMD']
    result = subprocess.run(command, input=buffer.getvalue(), capture_output=True, timeout=18, check=True)
    rows = list(csv.DictReader(io.StringIO(result.stdout.decode('utf-8')), delimiter='\t'))
    words = [row for row in rows if row['level'] == '5' and row['text'].strip()]
    if not words or len(words) > 3500: raise ValueError('OCR did not yield bounded text')
    confidence = sum(float(row['conf']) for row in words) / len(words)
    if confidence < 65 or any(float(row['conf']) < 30 for row in words): raise ValueError('OCR confidence too low')
    text, boxes, previous = '', [], None
    for row in words:
        line = (row['block_num'], row['par_num'], row['line_num'])
        if text: text += '\n' if line != previous else ' '
        start = len(text); text += row['text']; previous = line
        boxes.append({'start': start, 'end': len(text), 'page': page_number,
            'left': int(row['left']) / image.width, 'top': int(row['top']) / image.height,
            'width': int(row['width']) / image.width, 'height': int(row['height']) / image.height})
    return text, boxes, {'page': page_number, 'width': image.width, 'height': image.height, 'confidence': round(confidence, 1)}


def extract_ocr(content, kind):
    pages, boxes, parts = [], [], []
    if kind in ('png', 'jpg', 'jpeg'):
        image = Image.open(io.BytesIO(content))
        if image.width * image.height > MAX_PIXELS: raise ValueError('Image resolution too large')
        try:
            image.load(); text, boxes, page = recognize(image, 1)
        finally: image.close()
        return {'text': text, 'boxes': boxes, 'pages': [page], 'method': 'ocr'}
    import pypdfium2 as pdfium
    document = pdfium.PdfDocument(content)
    try:
        if not 1 <= len(document) <= 6: raise ValueError('OCR PDF page limit exceeded')
        for number in range(len(document)):
            page = document[number]
            try:
                width, height = page.get_size()
                if width * height * 4 > MAX_PIXELS: raise ValueError('PDF page resolution too large')
                bitmap = page.render(scale=2)
                try: text, page_boxes, info = recognize(bitmap.to_pil(), number + 1)
                finally: bitmap.close()
            finally: page.close()
            base = sum(len(part) + 1 for part in parts)
            parts.append(text)
            for box in page_boxes: box['start'] += base; box['end'] += base
            boxes.extend(page_boxes); pages.append(info)
            if sum(map(len, parts)) > 18000: raise ValueError('OCR text too large')
    finally: document.close()
    return {'text': '\n'.join(parts), 'boxes': boxes, 'pages': pages, 'method': 'ocr'}
