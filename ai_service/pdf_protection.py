"""Disposable raster-only PDF inspection/export. Never copy source PDF objects."""
import base64
import io
import json
import math
import sys
from PIL import ImageDraw
from pypdf import PdfReader
import pypdfium2 as pdfium
from dlp.masking import merge_regions
from document_ocr import recognize, MAX_PIXELS


def validate(content):
    if not content.startswith(b'%PDF-') or len(content) > 2 * 1024 * 1024:
        raise ValueError('Unsupported PDF')
    reader = PdfReader(io.BytesIO(content), strict=True)
    root = reader.trailer['/Root']
    if reader.is_encrypted or not 1 <= len(reader.pages) <= 6 or root.get('/AcroForm') or root.get('/Names') or root.get('/OpenAction') or root.get('/AA') or any(p.get('/Annots') or p.get('/AA') for p in reader.pages):
        raise ValueError('Interactive or oversized PDF')


def process(content, mode, regions):
    validate(content)
    document = pdfium.PdfDocument(content)
    images, pages, boxes, parts = [], [], [], []
    try:
        for number in range(len(document)):
            page = document[number]
            try:
                width, height = page.get_size()
                if width * height * 4 > MAX_PIXELS:
                    raise ValueError('Page too large')
                bitmap = page.render(scale=2)
                try:
                    image = bitmap.to_pil().convert('RGB')
                finally:
                    bitmap.close()
            finally:
                page.close()
            images.append(image)
            if mode == 'inspect':
                text, page_boxes, info = recognize(image, number + 1)
                base = sum(len(part) + 1 for part in parts)
                parts.append(text)
                if sum(map(len, parts)) > 18000:
                    raise ValueError('Text too long')
                for box in page_boxes:
                    box['start'] += base
                    box['end'] += base
                boxes.extend(page_boxes)
                preview = image.copy()
                preview.thumbnail((900, 1200))
                output = io.BytesIO()
                preview.save(output, format='PNG')
                info['preview'] = base64.b64encode(output.getvalue()).decode('ascii')
                pages.append(info)
                preview.close()
            else:
                draw = ImageDraw.Draw(image)
                # A value split across boxes by bidi reordering is masked as one region,
                # so the gap between the boxes cannot stay readable.
                for box in merge_regions(regions):
                    if box['page'] != number + 1:
                        continue
                    left = max(0, math.floor(box['left'] * image.width) - 3)
                    top = max(0, math.floor(box['top'] * image.height) - 3)
                    right = min(image.width, math.ceil((box['left'] + box['width']) * image.width) + 3)
                    bottom = min(image.height, math.ceil((box['top'] + box['height']) * image.height) + 3)
                    draw.rectangle((left, top, right, bottom), fill='black')
        if mode == 'inspect':
            return {'text': '\n'.join(parts), 'boxes': boxes, 'pages': pages}
        output = io.BytesIO()
        images[0].save(output, format='PDF', save_all=True, append_images=images[1:], resolution=144, title='', author='', subject='', keywords='', creator='', producer='Nuvora raster export')
        data = output.getvalue()
        # New image-only file, no source objects, attachments or text layer.
        reader = PdfReader(io.BytesIO(data), strict=True)
        if any(page.extract_text().strip() or page.get('/Annots') for page in reader.pages):
            raise ValueError('Unexpected export content')
        return {'pdf': base64.b64encode(data).decode('ascii')}
    finally:
        for image in images:
            image.close()
        document.close()


if __name__ == '__main__':
    try:
        if sys.platform != 'win32':
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (1024 * 1024 * 1024, 1024 * 1024 * 1024))
            resource.setrlimit(resource.RLIMIT_CPU, (90, 90))
        payload = json.loads(sys.stdin.buffer.read(3 * 1024 * 1024))
        result = process(base64.b64decode(payload['content'], validate=True), payload['mode'], payload.get('regions', []))
        sys.stdout.write(json.dumps(result, ensure_ascii=True))
    except Exception:
        sys.exit(1)
