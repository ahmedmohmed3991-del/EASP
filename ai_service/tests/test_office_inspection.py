import io
import unittest
import zipfile
from pathlib import Path

from office_inspection import inspect_image, inspect_office


def archive(parts):
    memory = io.BytesIO()
    with zipfile.ZipFile(memory, 'w') as output:
        for name, body in parts.items():
            output.writestr(name, body)
    return memory.getvalue()


def make_examples():
    word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main'
    drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
    document_rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    package_rel = 'http://schemas.openxmlformats.org/package/2006/relationships'
    docx = archive({
        'word/document.xml': f'<w:document xmlns:w="{word}"><w:body><w:p><w:r><w:t>Demo text</w:t></w:r>'
                             '<w:ins><w:r><w:t>Inserted text</w:t></w:r></w:ins>'
                             '<w:del><w:r><w:delText>revision@example.test</w:delText></w:r></w:del>'
                             '</w:p></w:body></w:document>',
        'word/comments.xml': f'<w:comments xmlns:w="{word}"><w:comment><w:p><w:r>'
                             '<w:t>comment@example.test</w:t></w:r></w:p></w:comment></w:comments>'
    })
    pptx = archive({
        'ppt/presentation.xml': f'<p:presentation xmlns:p="{presentation}" xmlns:r="{document_rel}">'
                                '<p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': f'<Relationships xmlns="{package_rel}">'
                                           f'<Relationship Id="rId1" Type="{document_rel}/slide" Target="slides/slide3.xml"/>'
                                           '</Relationships>',
        'ppt/slides/slide3.xml': f'<p:sld show="0" xmlns:p="{presentation}" xmlns:a="{drawing}">'
                                 '<a:t>Hidden synthetic slide</a:t></p:sld>',
        'ppt/slides/_rels/slide3.xml.rels': f'<Relationships xmlns="{package_rel}">'
                                          f'<Relationship Id="rId2" Type="{document_rel}/notesSlide" Target="../notesSlides/notesSlide3.xml"/>'
                                          f'<Relationship Id="rId3" Type="{document_rel}/comments" Target="../comments/comment3.xml"/>'
                                          '</Relationships>',
        'ppt/notesSlides/notesSlide3.xml': f'<p:notes xmlns:p="{presentation}" xmlns:a="{drawing}"><p:sp>'
                                           '<a:t>speaker@example.test</a:t></p:sp></p:notes>',
        'ppt/comments/comment3.xml': f'<p:cmLst xmlns:p="{presentation}"><p:cm><p:text>review@example.test</p:text></p:cm></p:cmLst>'
    })
    from PIL import Image
    import zxingcpp

    code = zxingcpp.create_barcode('Synthetic contact: qr@example.test', zxingcpp.BarcodeFormat.QRCode)
    bitmap = Image.fromarray(zxingcpp.write_barcode_to_image(code, scale=8))
    exif = Image.Exif()
    exif[34853] = {1: 'N', 2: (10.0, 0.0, 0.0), 3: 'E', 4: (20.0, 0.0, 0.0)}
    memory = io.BytesIO()
    bitmap.save(memory, format='JPEG', exif=exif)
    return {'review-demo.docx': docx, 'slides-demo.pptx': pptx, 'qr-location-demo.jpg': memory.getvalue()}


class OfficeInspectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.examples = make_examples()

    def test_word_includes_comments_and_deleted_content(self):
        result = inspect_office(self.examples['review-demo.docx'], 'docx')
        self.assertIn('revision@example.test', result['text'])
        self.assertIn('comment@example.test', result['text'])
        self.assertEqual({item['type']: item['count'] for item in result['findings']},
                         {'tracked_changes': 2, 'word_comments': 1})

    def test_powerpoint_tracks_presentation_index_and_review_parts(self):
        result = inspect_office(self.examples['slides-demo.pptx'], 'pptx')
        self.assertIn('speaker@example.test', result['text'])
        self.assertIn('review@example.test', result['text'])
        self.assertEqual({item['type']: item['location'] for item in result['findings']},
                         {'hidden_slide': 'Slide 1', 'speaker_notes': 'Slide 1', 'slide_comments': 'Slide 1'})

    def test_image_recovers_qr_text_and_indicates_gps_presence(self):
        findings, payloads = inspect_image(self.examples['qr-location-demo.jpg'])
        self.assertEqual(payloads, [('QR 1', 'Synthetic contact: qr@example.test')])
        self.assertEqual({item['type'] for item in findings}, {'qr_code', 'gps_metadata'})


if __name__ == '__main__':
    import sys
    if len(sys.argv) == 2:
        folder = Path(sys.argv[1])
        folder.mkdir(parents=True, exist_ok=True)
        for filename, data in make_examples().items():
            (folder / filename).write_bytes(data)
    else:
        unittest.main()

