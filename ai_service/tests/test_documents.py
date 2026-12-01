import io
import unittest
import zipfile
from document_extract import extract


def docx(xml, extras=None):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('word/document.xml', xml)
        for name, content in (extras or {}).items():
            archive.writestr(name, content)
    return buffer.getvalue()


XML = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Contact customer@example.com</w:t></w:r></w:p></w:body></w:document>'


class DocumentTests(unittest.TestCase):
    def test_unicode_text_and_csv_preserve_sensitive_values_for_dlp(self):
        for kind in ('txt', 'csv'):
            text = 'الاسم: أحمد محمد علي\ncustomer@example.com'
            self.assertEqual(extract(text.encode('utf-8-sig'), kind), text)

    def test_docx_includes_split_runs_and_headers(self):
        xml = XML.replace('customer@example.com', 'customer@</w:t></w:r><w:r><w:t>example.com')
        result = extract(docx(xml, {'word/header1.xml': XML.replace('Contact', 'Header')}), 'docx')
        self.assertEqual(result.count('customer@example.com'), 2)

    def test_unsupported_binary_empty_and_oversized_documents_fail_closed(self):
        for content, kind in [(b'', 'txt'), (b'\xff', 'txt'), (b'abc\x00', 'csv'), (b'a' * 18001, 'txt'),
                              (b'a' * (2 * 1024 * 1024 + 1), 'txt'), (b'not pdf', 'pdf'), (b'not zip', 'docx')]:
            with self.subTest(kind=kind, size=len(content)), self.assertRaises(Exception):
                extract(content, kind)

    def test_docx_images_macros_embedded_files_and_xml_entities_rejected(self):
        for extra in ['word/media/image.png', 'word/embeddings/file.bin', 'word/vbaProject.bin']:
            with self.assertRaises(ValueError): extract(docx(XML, {extra: b'demo'}), 'docx')
        with self.assertRaises(ValueError): extract(docx('<!DOCTYPE doc [<!ENTITY secret "x">]>' + XML), 'docx')

    def test_docx_rejects_dtd_in_utf16_and_utf8_xml(self):
        xml = XML.replace('customer@example.com', '&secret;')
        declaration = '<!DOCTYPE w:document [<!ENTITY secret "synthetic-sensitive-value">]>'
        for encoding in ['utf-8', 'utf-16', 'utf-16-be']:
            content = (f'<?xml version="1.0" encoding="{encoding}"?>' + declaration + xml).encode(encoding)
            with self.subTest(encoding=encoding), self.assertRaises(ValueError):
                extract(docx(content), 'docx')
        with self.assertRaises(ValueError): extract(docx(XML, {'word/huge.xml': b'a' * (2 * 1024 * 1024 + 1)}), 'docx')

    def test_pdf_text_and_blank_encrypted_pages(self):
        from pypdf import PdfWriter
        from pypdf.generic import NameObject, DictionaryObject, DecodedStreamObject
        writer = PdfWriter()
        page = writer.add_blank_page(width=400, height=400)
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        stream = DecodedStreamObject(); stream.set_data(b'BT /F1 12 Tf 20 300 Td (Contact customer@example.com) Tj ET')
        page[NameObject('/Contents')] = writer._add_object(stream)
        output = io.BytesIO(); writer.write(output)
        self.assertIn('customer@example.com', extract(output.getvalue(), 'pdf'))
        writer.add_blank_page(width=400, height=400); output = io.BytesIO(); writer.write(output)
        with self.assertRaises(ValueError): extract(output.getvalue(), 'pdf')
        writer.encrypt('demo'); output = io.BytesIO(); writer.write(output)
        with self.assertRaises(ValueError): extract(output.getvalue(), 'pdf')


if __name__ == '__main__': unittest.main()
