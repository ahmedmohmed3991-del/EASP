"""Build the fictional university workbook and its corrected variant."""
from pathlib import Path
from openpyxl import Workbook
from openpyxl.comments import Comment

ROOT = Path(__file__).resolve().parents[2] / 'frontend' / 'public' / 'demo'


def main():
    book = Workbook()
    sheet = book.active
    sheet.title = 'Students'
    sheet.append(['Name', 'Major', 'Student code', 'Course', 'Grade', 'Notes', 'Internal email'])
    sheet.append(['Mira Demo • National ID: 39902310100000', 'Computer Science',
                  'LAB-001', 'Networks', 91, 'Orientation only', 'private-one@example.test'])
    sheet.append(['Omar Example', 'Information Systems', 'LAB-002', 'Databases', 87,
                  'National ID: 39902310100000', 'private-two@example.test'])
    sheet.append(['Synthetic Hidden', 'Engineering', 'LAB-003', 'Programming', 75,
                  'hidden-row@example.test'])
    sheet['B2'].comment = Comment('For internal use: comment@example.test', 'Synthetic fixture')
    sheet.row_dimensions[4].hidden = True
    sheet.column_dimensions['G'].hidden = True
    hidden = book.create_sheet('Internal archive')
    hidden.sheet_state = 'veryHidden'
    hidden['A1'] = 'archive@example.test'
    sheet.freeze_panes = 'A2'
    for column in ['A', 'B', 'C', 'D', 'F', 'G']:
        sheet.column_dimensions[column].width = 33
    book.save(ROOT / 'university-students.xlsx')
    sheet['A2'] = 'Mira Demo'
    book.save(ROOT / 'university-students-corrected.xlsx')


if __name__ == '__main__':
    main()

