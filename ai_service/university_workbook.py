"""Inspect bounded XLSX files and rebuild recipient workbooks from literal values."""
import base64
import datetime as dt
import io
import json
import math
import sys
import zipfile

from openpyxl import Workbook, load_workbook
from openpyxl.utils import column_index_from_string

MAX_BYTES = 2 * 1024 * 1024
MAX_CELLS = 6000
FIXED_TIME = dt.datetime(2000, 1, 1)


def checked_archive(content, required):
    if not 0 < len(content) <= MAX_BYTES:
        raise ValueError('Document size invalid')
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        members = archive.infolist()
        names = [item.filename for item in members]
        if (len(members) > 300 or len(names) != len(set(names)) or required not in names
                or sum(item.file_size for item in members) > 8 * 1024 * 1024):
            raise ValueError('Invalid or oversized Office archive')
        if any(item.flag_bits & 1 or item.file_size > MAX_BYTES for item in members):
            raise ValueError('Unsupported archive member')
        if any('vbaproject' in name.lower() or '/embeddings/' in name.lower()
               or name.startswith('xl/externalLinks/') for name in names):
            raise ValueError('Macros, external links and embedded objects are unsupported')
        for name in names:
            if name.lower().endswith(('.xml', '.rels')):
                xml = archive.read(name)
                # OOXML uses UTF-8 here. Reject alternate encodings and declarations of entities.
                xml.decode('utf-8-sig')
                if b'\0' in xml or b'<!DOCTYPE' in xml.upper() or b'<!ENTITY' in xml.upper():
                    raise ValueError('Unsafe XML')


def cell_value(value):
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, dt.timedelta):
        return str(value)
    if type(value) in (str, bool, int) or value is None:
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    raise ValueError('Unsupported cell value')


def inspect_workbook(content):
    checked_archive(content, 'xl/workbook.xml')
    book = load_workbook(io.BytesIO(content), keep_links=False, data_only=False)
    cached = None
    try:
        if len(book.sheetnames) > 24 or len(book.worksheets) != len(book.sheetnames):
            raise ValueError('Workbook sheet limit exceeded or chart sheet present')
        sheets = []
        total = 0
        for sheet in book.worksheets:
            if sheet.max_row > 2001 or sheet.max_column > 100:
                raise ValueError('Worksheet dimensions exceed inspection limits')
            hidden_rows = [i for i, dim in sheet.row_dimensions.items() if dim.hidden or dim.height == 0]
            if sheet.sheet_format.zeroHeight:
                hidden_rows.extend(i for i in range(1, sheet.max_row + 1) if i not in sheet.row_dimensions)
            hidden_rows = sorted(set(hidden_rows))
            if len(hidden_rows) > 2001:
                raise ValueError('Too many hidden rows')
            hidden_row_set = set(hidden_rows)
            hidden_columns = []
            for dim in sheet.column_dimensions.values():
                if dim.hidden or dim.width == 0:
                    start = dim.min or column_index_from_string(dim.index)
                    end = dim.max or start
                    if 1 <= start <= end <= 16384:
                        hidden_columns.append([start, end])
                    else:
                        raise ValueError('Invalid hidden column range')
            cells = []
            # The sparse loaded cell map avoids materializing a rectangular grid of empty cells.
            for _, cell in sorted(sheet._cells.items()):
                if cell.value is None and not cell.comment:
                    continue
                total += 1
                if total > MAX_CELLS:
                    raise ValueError('Workbook cell limit exceeded')
                hidden = []
                if sheet.sheet_state != 'visible':
                    hidden.append('sheet')
                if cell.row in hidden_row_set:
                    hidden.append('row')
                if any(start <= cell.column <= end for start, end in hidden_columns):
                    hidden.append('column')
                formula = cell.data_type == 'f'
                value = cell.value
                cached_value = None
                if formula:
                    if cached is None:
                        cached = load_workbook(io.BytesIO(content), keep_links=False, data_only=True)
                    cached_value = cell_value(cached[sheet.title][cell.coordinate].value)
                    if not isinstance(value, str):
                        value = getattr(value, 'text', None) or '[structured formula]'
                cells.append(dict(address=cell.coordinate, row=cell.row, column=cell.column,
                                  hidden=hidden, formula=formula, error=cell.data_type == 'e',
                                  value=cell_value(value), cached=cached_value,
                                  comment=cell.comment.text if cell.comment else None))
            sheets.append(dict(name=sheet.title, state=sheet.sheet_state, hiddenRows=hidden_rows,
                               hiddenColumns=hidden_columns, cells=cells))
        return {'sheets': sheets}
    finally:
        if cached is not None:
            cached.close()
        book.close()


def build_workbook(rows):
    if not rows or len(rows) > 2001 or not 1 <= len(rows[0]) <= 6:
        raise ValueError('Recipient dimensions exceed limits')
    book = Workbook()
    book.properties.creator = 'Nuvora'
    book.properties.created = FIXED_TIME
    book.properties.modified = FIXED_TIME
    sheet = book.active
    sheet.title = 'Recipient'
    sheet.freeze_panes = 'A2'
    for row_index, row in enumerate(rows, 1):
        if len(row) != len(rows[0]):
            raise ValueError('Invalid recipient row')
        for column, value in enumerate(row, 1):
            if value is not None:
                cell = sheet.cell(row_index, column, cell_value(value))
                if isinstance(value, str):
                    cell.data_type = 's'  # Literal values, including strings beginning with "=".
    raw = io.BytesIO()
    book.save(raw)
    stable = io.BytesIO()
    with zipfile.ZipFile(raw) as source, zipfile.ZipFile(stable, 'w', zipfile.ZIP_DEFLATED) as target:
        for name in sorted(source.namelist()):
            content = source.read(name)
            if name == 'docProps/core.xml':
                from re import sub
                content = sub(rb'(<dcterms:modified[^>]*>)[^<]+', rb'\g<1>2000-01-01T00:00:00Z', content)
            entry = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
            target.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED)
    result = stable.getvalue()
    if len(result) > MAX_BYTES:
        raise ValueError('Recipient file exceeds size limit')
    return result


if __name__ == '__main__':
    try:
        if sys.platform != 'win32':
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
        request = json.loads(sys.stdin.buffer.read(3 * 1024 * 1024))
        if request['mode'] == 'inspect':
            result = inspect_workbook(base64.b64decode(request['content'], validate=True))
        elif request['mode'] == 'build':
            result = {'content': base64.b64encode(build_workbook(request['rows'])).decode('ascii')}
        else:
            raise ValueError('Unknown operation')
        sys.stdout.write(json.dumps(result, ensure_ascii=True, allow_nan=False))
    except Exception:
        sys.exit(1)

