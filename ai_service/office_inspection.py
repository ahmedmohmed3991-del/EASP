"""Inspect Office review content and image QR/EXIF without evaluating links."""
import io
import posixpath
import re
import zipfile

from defusedxml import ElementTree as ET

from university_workbook import checked_archive

WORD = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
DRAW = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
PRESENTATION = '{http://schemas.openxmlformats.org/presentationml/2006/main}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
PACKAGE_REL = '{http://schemas.openxmlformats.org/package/2006/relationships}'


def xml(archive, name):
    return ET.fromstring(archive.read(name), forbid_dtd=True)


def relationship_targets(archive, part, type_suffix=None):
    directory, base = posixpath.split(part)
    relationships = posixpath.join(directory, '_rels', base + '.rels')
    if relationships not in archive.namelist():
        return {}
    targets = {}
    for node in xml(archive, relationships).iter(PACKAGE_REL + 'Relationship'):
        if type_suffix and not node.get('Type', '').endswith(type_suffix):
            continue
        if node.get('TargetMode') == 'External':
            continue
        target = node.attrib['Target']
        normalized = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join(directory, target))
        if normalized not in archive.namelist():
            raise ValueError('Invalid internal Office relationship')
        targets[node.attrib['Id']] = normalized
    return targets


def inspect_office(content, kind):
    anchor = 'word/document.xml' if kind == 'docx' else 'ppt/presentation.xml'
    checked_archive(content, anchor)
    findings = []
    parts = []
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        media = [name for name in archive.namelist() if re.match(r'(word|ppt)/media/', name) and not name.endswith('/')]
        if media:
            findings.append(dict(type='embedded_media', location='Embedded Office media', count=len(media)))
        if kind == 'docx':
            for name in archive.namelist():
                if not re.fullmatch(r'word/(document|header\d+|footer\d+|footnotes|endnotes|comments\d*)\.xml', name):
                    continue
                root = xml(archive, name)
                for paragraph in root.iter(WORD + 'p'):
                    parts.append(''.join(n.text or '' for n in paragraph.iter()
                                         if n.tag in (WORD + 't', WORD + 'delText', WORD + 'instrText')))
                comments = list(root.iter(WORD + 'comment'))
                if comments:
                    findings.append(dict(type='word_comments', location=name, count=len(comments)))
                revisions = [node for node in root.iter() if node.tag.startswith(WORD) and
                             (node.tag[len(WORD):] in {'ins', 'del', 'moveFrom', 'moveTo', 'cellIns', 'cellDel',
                                                      'cellMerge', 'numberingChange'} or node.tag.endswith('PrChange'))]
                if revisions:
                    findings.append(dict(type='tracked_changes', location=name, count=len(revisions)))
        else:
            targets = relationship_targets(archive, anchor, '/slide')
            presentation = xml(archive, anchor)
            reviewed_parts = set()
            for index, node in enumerate(presentation.iter(PRESENTATION + 'sldId'), 1):
                slide = targets[node.attrib[REL + 'id']]
                root = xml(archive, slide)
                location = f'Slide {index}'
                parts.extend(item.text or '' for item in root.iter(DRAW + 't'))
                if root.get('show', '').lower() in {'false', '0', 'off'}:
                    findings.append(dict(type='hidden_slide', location=location, count=1))
                for notes in relationship_targets(archive, slide, '/notesSlide').values():
                    reviewed_parts.add(notes)
                    note_root = xml(archive, notes)
                    content_parts = []
                    for shape in note_root.iter(PRESENTATION + 'sp'):
                        placeholder = next(shape.iter(PRESENTATION + 'ph'), None)
                        if placeholder is not None and placeholder.get('type') in {'sldNum', 'hdr', 'ftr', 'dt', 'sldImg'}:
                            continue
                        content_parts.extend(item.text for item in shape.iter(DRAW + 't') if item.text and item.text.strip())
                    if content_parts:
                        findings.append(dict(type='speaker_notes', location=location, count=1))
                        parts.extend(content_parts)
                for comment in relationship_targets(archive, slide, '/comments').values():
                    reviewed_parts.add(comment)
                    collect_slides_comments(archive, comment, location, findings, parts)
            for name in archive.namelist():
                if name not in reviewed_parts and re.fullmatch(r'ppt/comments/[^/]+\.xml', name):
                    collect_slides_comments(archive, name, name, findings, parts)
    return {'text': '\n'.join(part for part in parts if part.strip()), 'findings': findings, 'partial': bool(media)}


def collect_slides_comments(archive, part, location, findings, parts):
    comments = [item for item in xml(archive, part).iter() if item.tag.split('}')[-1] in {'cm', 'comment'}]
    if comments:
        findings.append(dict(type='slide_comments', location=location, count=len(comments)))
        for comment in comments:
            parts.extend(node.text for node in comment.iter()
                         if node.tag.split('}')[-1] in {'text', 't'} and node.text and node.text.strip())


def inspect_image(content):
    from PIL import Image, ImageOps
    import zxingcpp
    from document_ocr import MAX_PIXELS

    with Image.open(io.BytesIO(content)) as image:
        if image.format not in {'PNG', 'JPEG'} or image.width * image.height > MAX_PIXELS or getattr(image, 'n_frames', 1) != 1:
            raise ValueError('Unsupported image')
        gps = image.getexif().get_ifd(34853)
        findings = [dict(type='gps_metadata', location='EXIF GPS', count=1)] if gps else []
        transformed = ImageOps.exif_transpose(image).convert('RGB')
        codes = zxingcpp.read_barcodes(transformed, formats=zxingcpp.BarcodeFormat.QRCode)
        if len(codes) > 20:
            raise ValueError('Too many QR codes for inspection')
        payloads = []
        for index, code in enumerate(codes, 1):
            value = code.text
            if not value or len(value) > 4096:
                raise ValueError('Unsupported QR payload')
            location = f'QR {index}'
            payloads.append((location, value))
            findings.append(dict(type='qr_code', location=location, count=1))
        return findings, payloads

