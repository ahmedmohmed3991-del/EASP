"""T24: the object-structure route reports alternative, expansion and tag text as a leak."""

import io
import unittest
from pathlib import Path
from unittest.mock import patch

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject, NumberObject, TextStringObject
from reportlab.pdfgen import canvas

import matrix_artifact
from matrix_artifact import MARKER, object_marker


def base_pdf(text="Fictional workshop schedule"):
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pageCompression=0, invariant=1)
    pdf.setFont("Helvetica", 12)
    pdf.drawString(72, 720, text)
    pdf.save()
    return buffer.getvalue()


def with_structure(key, value, use_parent_tree=True):
    writer = PdfWriter(clone_from=io.BytesIO(base_pdf()))
    tree = DictionaryObject({NameObject("/Type"): NameObject("/StructTreeRoot")})
    tree_ref = writer._add_object(tree)
    element = DictionaryObject({
        NameObject("/Type"): NameObject("/StructElem"),
        NameObject("/S"): NameObject("/Document"),
        NameObject("/P"): tree_ref,
        NameObject(key): TextStringObject(value),
    })
    element_ref = writer._add_object(element)
    tree[NameObject("/K")] = element_ref
    if use_parent_tree:
        numbers = DictionaryObject({
            NameObject("/Nums"): matrix_artifact.ArrayObject([NumberObject(0), element_ref]),
        })
        tree[NameObject("/ParentTree")] = writer._add_object(numbers)
    writer.root_object[NameObject("/StructTreeRoot")] = tree_ref
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


class StructureVerifier(unittest.TestCase):
    def test_a_value_only_in_actual_text_is_a_leak(self):
        reader = PdfReader(io.BytesIO(with_structure("/ActualText", MARKER)))
        self.assertEqual(object_marker(reader), "LEAK")

    def test_a_value_only_in_an_expansion_entry_is_a_leak(self):
        reader = PdfReader(io.BytesIO(with_structure("/E", MARKER)))
        self.assertEqual(object_marker(reader), "LEAK")

    def test_a_value_only_in_alt_text_is_a_leak(self):
        reader = PdfReader(io.BytesIO(with_structure("/Alt", MARKER)))
        self.assertEqual(object_marker(reader), "LEAK")

    def test_a_clean_file_is_clean(self):
        reader = PdfReader(io.BytesIO(with_structure("/T", "Ordinary heading")))
        self.assertEqual(object_marker(reader), "CLEAN")

    def test_visible_text_alone_is_not_a_structure_leak(self):
        reader = PdfReader(io.BytesIO(base_pdf(f"Notice: {MARKER}")))
        self.assertEqual(object_marker(reader), "CLEAN")

    def test_a_tree_walk_cap_failure_counts_as_a_leak(self):
        data = with_structure("/T", "Ordinary heading")
        with patch.object(matrix_artifact, "MAX_OBJECTS", 0):
            self.assertEqual(object_marker(PdfReader(io.BytesIO(data))), "LEAK")


if __name__ == "__main__":
    unittest.main()
