const DEFAULT_POLICIES = [
  { id: 'training', version: 1, name: 'Training placement', recipient: 'Training company',
    purpose: 'Training placement', fields: ['name', 'major'] },
  { id: 'exams', version: 1, name: 'Examination results', recipient: 'Examination committee',
    purpose: 'Review examination results', fields: ['studentCode', 'course', 'grade'] }
];
const FIELDS = {
  name: ['Name', 'Student name', 'الاسم', 'اسم الطالب'],
  major: ['Major', 'Specialization', 'التخصص'],
  studentCode: ['Student code', 'كود الطالب', 'رمز الطالب'],
  course: ['Course', 'المقرر'],
  grade: ['Grade', 'الدرجة'],
  notes: ['Notes', 'ملاحظات', 'الملاحظات']
};
const normalized = value => typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';
const fieldFor = value => Object.keys(FIELDS).find(field => FIELDS[field].some(alias => normalized(alias) === normalized(value)));
const label = field => FIELDS[field][0];

class SharingError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

function buildDecision(book, sheetName, policy) {
  const sheet = book.sheets.find(entry => entry.name === sheetName && entry.state === 'visible');
  if (!sheet) throw new SharingError('Choose a visible source sheet.');
  const affectedFields = book.sheets.filter(entry => entry !== sheet).map(entry => ({
    sheet: entry.name, action: 'remove', reason: entry.state === 'visible' ? 'other_sheet' : 'hidden_sheet'
  }));
  const add = (target, action, reason) => affectedFields.push({ sheet: sheet.name, ...target, action, reason });
  const columns = new Map();
  const encounteredColumns = new Set(sheet.cells.map(cell => cell.column));
  const headers = new Map(sheet.cells.filter(cell => cell.row === 1).map(cell => [cell.column, cell]));
  for (const column of encounteredColumns) {
    const header = headers.get(column);
    const field = fieldFor(header?.value);
    const hidden = sheet.hiddenColumns.some(([start, end]) => column >= start && column <= end);
    const target = { column, ...(field && { field }) };
    if (hidden) add(target, 'remove', 'hidden_column');
    else if (!policy.fields.includes(field)) add(target, 'remove', 'outside_policy');
    else if (header.formula || header.error || header.hidden.length || columns.has(field)) {
      throw new SharingError('Allowed fields require one visible, literal header each in row 1.');
    } else {
      columns.set(field, column);
      add(target, 'keep', 'allowed_field');
    }
  }
  if (policy.fields.some(field => !columns.has(field))) {
    throw new SharingError('Missing or hidden allowed headers on row 1: ' +
      policy.fields.filter(field => !columns.has(field)).map(label).join(', '));
  }
  for (const row of sheet.hiddenRows) add({ row }, 'remove', 'hidden_row');

  const columnFields = new Map(Array.from(columns, ([field, index]) => [index, field]));
  const dataRows = new Map();
  for (const cell of sheet.cells) {
    const field = columnFields.get(cell.column);
    if (!field || cell.hidden.length) continue;
    if (cell.comment) add({ address: cell.address, field }, 'remove', 'cell_comment');
    if (cell.row === 1) continue;
    if (cell.formula || cell.error) {
      add({ address: cell.address, field }, 'remove', cell.formula ? 'formula' : 'invalid_value');
      continue;
    }
    if (cell.value === null || cell.value === '') continue;
    if (!dataRows.has(cell.row)) dataRows.set(cell.row, new Map());
    dataRows.get(cell.row).set(field, cell.value);
  }
  const sourceRows = [1, ...Array.from(dataRows.keys()).sort((a, b) => a - b)];
  const rows = [policy.fields.map(label), ...sourceRows.slice(1).map(row =>
    policy.fields.map(field => dataRows.get(row).get(field) ?? null))];
  const decision = { policy, sheet: sheet.name, reasons: ['recipient_allowlist', 'new_values_only_file', 'scan_recipient_bytes'], affectedFields };
  return { rows, sourceRows, sourceColumns: policy.fields.map(field => columns.get(field)), decision };
}

const sensitiveFields = { name: 'STUDENT_NAME_FIELD', studentCode: 'STUDENT_CODE_FIELD', grade: 'STUDENT_GRADE_FIELD' };
const nameTypes = new Set(['ARABIC_PERSON_NAME', 'ARABIZI_PERSON_NAME', 'PERSON', 'PERSON_NAME']);
function makeChunks(records) {
  const chunks = [];
  let text = '', length = 0, spans = [];
  for (const record of records) {
    const size = Array.from(record.text).length;
    if (!size || !record.text.trim()) continue;
    if (size > 16000 || record.text.includes('\0')) throw new SharingError('A cell exceeds inspection limits.');
    if (length + size > 17000 || spans.length >= 100) {
      chunks.push({ text, spans });
      text = ''; length = 0; spans = [];
    }
    spans.push({ start: length, end: length + size, location: record.location });
    text += record.text + '\n';
    length += size + 1;
  }
  if (spans.length) chunks.push({ text, spans });
  if (chunks.length > 60 || chunks.reduce((sum, chunk) => sum + chunk.text.length, 0) > 90000) {
    throw new SharingError('Workbook text exceeds inspection limits.');
  }
  return chunks;
}

async function scanWorkbook(book, userId, nameColumn = 0, sourceScan = false) {
  const ai = require('./aiServiceClient');
  const { checkedDlp } = require('./gatewayService');
  const confidential = require('./confidentialDetection');
  const findings = [];
  const records = [];
  for (const sheet of book.sheets) {
    const fieldsByColumn = new Map(sheet.cells.filter(cell => cell.row === 1 && !cell.formula)
      .map(cell => [cell.column, fieldFor(cell.value)]));
    for (const cell of sheet.cells) {
      const location = { sheet: sheet.name, address: cell.address, row: cell.row, column: cell.column, hidden: cell.hidden };
      if (cell.value !== null) records.push({ text: String(cell.value), location: { ...location, part: cell.formula ? 'formula' : 'value' } });
      if (cell.cached !== null && cell.cached !== undefined) records.push({ text: String(cell.cached), location: { ...location, part: 'cached_formula' } });
      if (cell.comment) records.push({ text: cell.comment, location: { ...location, part: 'comment' } });
      const classified = sensitiveFields[fieldsByColumn.get(cell.column)];
      if (sourceScan && classified && cell.row > 1 && cell.value !== null && cell.value !== '') {
        findings.push({ ...location, part: 'value', type: classified });
      }
    }
  }
  for (const { text, spans } of makeChunks(records)) {
    const dlp = checkedDlp(await ai.scanDlp(text, userId), text);
    const matches = [...dlp.entities, ...await confidential.inspect(text)];
    for (const entity of matches) {
      for (const span of spans) {
        if (entity.start >= span.end || entity.end <= span.start) continue;
        if (span.location.column === nameColumn && span.location.row > 1 &&
          nameTypes.has(entity.entity_type) && entity.start >= span.start && entity.end <= span.end) continue;
        findings.push({ ...span.location, type: entity.entity_type });
      }
    }
    if (findings.length > 600) throw new SharingError('Workbook has too many findings for complete review.');
  }
  if (findings.length > 600) throw new SharingError('Workbook has too many findings for complete review.');
  return Array.from(new Map(findings.map(f => [JSON.stringify(f), f])).values());
}

module.exports = { DEFAULT_POLICIES, FIELDS, SharingError, buildDecision, scanWorkbook };

