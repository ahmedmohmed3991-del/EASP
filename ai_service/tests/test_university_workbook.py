import io
import unittest
from openpyxl import Workbook, load_workbook
from university_workbook import inspect_workbook, build_workbook


class UniversityWorkbookTests(unittest.TestCase):
    def test_hidden_cells_and_values_only_deterministic_export(self):
        book = Workbook()
        sheet = book.active
        sheet.title = 'Students'
        sheet.append(['Name', 'Major', 'Student code', 'Course', 'Grade', 'Notes'])
        sheet.append(['Demo Person', 'Computing', 'T-001', 'Networking', 91, 'private'])
        sheet.append(['Hidden Row', 'Computing'])
        sheet.row_dimensions[3].hidden = True
        sheet.column_dimensions['F'].hidden = True
        book.create_sheet('Private').sheet_state = 'veryHidden'
        book['Private']['A1'] = 'secret@example.test'
        memory = io.BytesIO()
        book.save(memory)

        result = inspect_workbook(memory.getvalue())
        self.assertEqual(result['sheets'][1]['state'], 'veryHidden')
        cells = {cell['address']: cell for cell in result['sheets'][0]['cells']}
        self.assertEqual(cells['A3']['hidden'], ['row'])
        self.assertEqual(cells['F2']['hidden'], ['column'])
        rows = [['Name', 'Major'], ['Demo Person', '=1+1']]
        content = build_workbook(rows)
        self.assertEqual(content, build_workbook(rows))
        exported = load_workbook(io.BytesIO(content))
        self.assertEqual(exported.sheetnames, ['Recipient'])
        self.assertEqual(list(exported.active.values), [tuple(row) for row in rows])
        self.assertEqual(exported.active['B2'].data_type, 's')

