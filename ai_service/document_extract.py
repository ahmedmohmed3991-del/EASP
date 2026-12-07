"""Bounded, text-only extraction. No original attachment is released or retained."""
import io
import json
import subprocess
import sys
import zipfile
from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException

MAX_BYTES = 2 * 1024 * 1024
MAX_TEXT = 18000


def checked(text):
    if not text.strip() or len(text) > MAX_TEXT or '\x00' in text:
        raise ValueError('Empty, binary or oversized document text')
    return text


def extract(content, kind):
    if not content or len(content) > MAX_BYTES:
        raise ValueError('Document size invalid')
    if kind in ('txt', 'csv'):
        text = content.decode('utf-8-sig', errors='strict')
        if any(ord(c) < 32 and c not in '\n\r\t' for c in text):
            raise ValueError('Binary data is not text')
        return checked(text)
    if kind == 'docx':
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            members = archive.infolist()
            names = [item.filename for item in members]
            if len(members) > 300 or len(set(names)) != len(names) or 'word/document.xml' not in names:
                raise ValueError('Invalid DOCX')
            if sum(item.file_size for item in members) > 8 * 1024 * 1024:
                raise ValueError('Expanded archive too large')
            if any(item.flag_bits & 1 or item.file_size > 2 * 1024 * 1024 for item in members):
                raise ValueError('Encrypted or oversized archive member')
            if any(n.startswith(('word/media/', 'word/embeddings/')) or 'vbaproject' in n.lower() for n in names):
                raise ValueError('Images, embedded files and macros are unsupported')
            parts = []
            for item in members:
                if not item.filename.startswith('word/') or not item.filename.endswith('.xml'):
                    continue
                xml = archive.read(item)
                if b'<!DOCTYPE' in xml.upper() or b'<!ENTITY' in xml.upper():
                    raise ValueError('XML entities are unsupported')
                try:
                    root = ET.fromstring(xml, forbid_dtd=True)
                except DefusedXmlException:
                    raise ValueError('XML declarations and entities are unsupported') from None
                ns = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
                paragraphs = root.iter(ns + 'p')
                parts.extend(''.join(node.text or '' for node in p.iter() if node.tag in (ns + 't', ns + 'delText', ns + 'instrText')) for p in paragraphs)
            return checked('\n'.join(parts))
    if kind == 'pdf':
        from pypdf import PdfReader
        if not content.startswith(b'%PDF-'):
            raise ValueError('Invalid PDF signature')
        reader = PdfReader(io.BytesIO(content), strict=True)
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 30:
            raise ValueError('Encrypted or oversized PDF')
        root = reader.trailer['/Root']
        if root.get('/AcroForm') or root.get('/Names') or root.get('/OpenAction'):
            raise ValueError('Interactive PDFs and attachments are unsupported')
        parts = []
        for page in reader.pages:
            if page.get('/Annots') or page.images:
                raise ValueError('Images and annotations require a separate inspection workflow')
            stream = page.get_contents()
            if stream and len(stream.get_data()) > 2 * 1024 * 1024:
                raise ValueError('PDF page stream too large')
            text = page.extract_text()
            if not text or not text.strip():
                raise ValueError('Every page must contain extractable text')
            parts.append(text)
            if sum(map(len, parts)) > MAX_TEXT:
                raise ValueError('PDF text too large')
        return checked('\n'.join(parts))
    raise ValueError('Unsupported format')


if __name__ == '__main__':
    try:
        if sys.platform != 'win32':
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
            resource.setrlimit(resource.RLIMIT_CPU, (60, 60))
        content = sys.stdin.buffer.read(MAX_BYTES + 1)
        if not content or len(content) > MAX_BYTES: raise ValueError('File size invalid')
        kind = sys.argv[1]
        if kind in ('png', 'jpg', 'jpeg'):
            from document_ocr import extract_ocr
            from office_inspection import inspect_image
            findings, payloads = inspect_image(content)
            try:
                result = extract_ocr(content, kind)
            except (ValueError, OSError, subprocess.SubprocessError):
                if not findings:
                    raise
                result = {'text': '', 'method': 'metadata', 'boxes': [], 'pages': [], 'partial': True}
            result['findings'] = findings
            lines = [result['text'], *(label + ':\n' + value for label, value in payloads)]
            if any(item['type'] == 'gps_metadata' for item in findings):
                lines.append('Image has EXIF GPS metadata.')
            result['text'] = '\n'.join(line for line in lines if line)
        elif kind in ('docx', 'pptx'):
            from office_inspection import inspect_office
            result = inspect_office(content, kind)
            result.update(method='office', boxes=[], pages=[])
            if not result['text'] and result['findings']:
                result['text'] = 'Office review metadata was detected.'
        else:
            try: result = {'text': extract(content, sys.argv[1]), 'method': 'text', 'boxes': [], 'pages': []}
            except ValueError:
                if sys.argv[1] != 'pdf': raise
                # Only image/text extraction failures may use OCR; reject encrypted/interactive PDFs first.
                from pypdf import PdfReader
                reader = PdfReader(io.BytesIO(content), strict=True)
                root = reader.trailer['/Root']
                if reader.is_encrypted or root.get('/AcroForm') or root.get('/Names') or root.get('/OpenAction') or any(p.get('/Annots') for p in reader.pages): raise ValueError('Unsupported PDF')
                from document_ocr import extract_ocr
                result = extract_ocr(content, sys.argv[1])
        checked(result['text'])
        sys.stdout.write(json.dumps(result, ensure_ascii=True))
    except Exception:
        # Never echo parsing errors: they can contain document content.
        sys.exit(1)
