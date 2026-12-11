'use strict';

const path = require('node:path');
const Excel = require('exceljs');
const { ImportError } = require('./errors');

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 50000;
const MAX_COLUMNS = 100;
const MAX_SHEETS = 24;

function fail(message, code = 'IMPORT_FILE_INVALID') {
  throw new ImportError(message, 400, code);
}

function cellValue(cell) {
  const value = cell?.value;
  if (value == null) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((part) => part.text || '').join('').trim();
    if (value.text != null) return String(value.text).trim();
    if (value.hyperlink != null && value.text == null) return String(value.hyperlink).trim();
    // Formulas are never evaluated. Excel's cached result is display data only.
    if (value.formula != null || value.sharedFormula != null) {
      return value.result == null || typeof value.result === 'object' ? '' : value.result;
    }
    if (value.result != null) return value.result;
    return '';
  }
  return typeof value === 'string' ? value.trim() : value;
}

function dedupeHeaders(values) {
  const seen = new Map();
  return values.map((value, index) => {
    let header = String(value == null ? '' : value).trim();
    if (!header) return null;
    const key = header.toLowerCase();
    const count = (seen.get(key) || 0) + 1;
    seen.set(key, count);
    if (count > 1) header = `${header}_${count}`;
    return { header, index };
  }).filter(Boolean);
}

function detectHeaderRow(rows, explicit) {
  if (explicit) {
    const row = Number(explicit);
    if (!Number.isInteger(row) || row < 1 || row > MAX_ROWS) fail('Header row must be a positive row number.', 'IMPORT_HEADER_INVALID');
    return row;
  }
  const limit = Math.min(rows.length, 10);
  let best = 1;
  let bestScore = -1;
  for (let index = 0; index < limit; index += 1) {
    const score = rows[index].filter((value) => value !== '' && value != null).length;
    if (score > bestScore) { best = index + 1; bestScore = score; }
  }
  return best;
}

function splitCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delimiter = ['\t', ';', ','].map((candidate) => ({ candidate, count: firstLine.split(candidate).length - 1 }))
    .sort((a, b) => b.count - a.count)[0];
  if (!delimiter || delimiter.count === 0) fail('CSV file has no delimiter (expected comma, semicolon or tab).', 'IMPORT_CSV_INVALID');
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { value += '"'; index += 1; } else quoted = false;
      } else value += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === delimiter.candidate) { row.push(value.trim()); value = ''; continue; }
    if (char === '\n') { row.push(value.trim()); rows.push(row); row = []; value = ''; continue; }
    if (char === '\r') continue;
    value += char;
  }
  if (quoted) fail('CSV file has an unterminated quoted field.', 'IMPORT_CSV_INVALID');
  if (value !== '' || row.length) { row.push(value.trim()); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every((cell) => cell === '')) rows.pop();
  return rows;
}

function tableToSheet(name, table, headerRow) {
  if (!table.length) fail('File contains no rows.', 'IMPORT_EMPTY');
  if (table.length > MAX_ROWS + 10) fail(`File exceeds ${MAX_ROWS} data rows.`, 'IMPORT_TOO_MANY_ROWS');
  const headerIndex = detectHeaderRow(table, headerRow);
  const headerRowValues = table[headerIndex - 1] || [];
  const headers = dedupeHeaders(headerRowValues);
  if (!headers.length) fail('Header row contains no column names.', 'IMPORT_HEADER_INVALID');
  if (headers.length > MAX_COLUMNS) fail(`File exceeds ${MAX_COLUMNS} columns.`, 'IMPORT_TOO_MANY_COLUMNS');
  const rows = [];
  for (let index = headerIndex; index < table.length; index += 1) {
    const values = table[index] || [];
    if (values.every((cell) => cell == null || cell === '')) continue;
    const record = { __row: index + 1 };
    headers.forEach(({ header, index: column }) => { record[header] = values[column] == null ? '' : values[column]; });
    rows.push(record);
    if (rows.length > MAX_ROWS) fail(`File exceeds ${MAX_ROWS} data rows.`, 'IMPORT_TOO_MANY_ROWS');
  }
  return { name, headerRow: headerIndex, headers: headers.map(({ header }) => header), rows };
}

function assertFile(buffer, filename) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail('Uploaded file is empty.', 'IMPORT_EMPTY');
  if (buffer.length > MAX_BYTES) fail('File exceeds the 25 MiB limit.', 'IMPORT_TOO_LARGE');
  const extension = path.extname(String(filename || '')).toLowerCase();
  if (extension === '.xls' || buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    fail('Legacy .xls files are not supported. Save the workbook as .xlsx or .csv.', 'IMPORT_FORMAT_UNSUPPORTED');
  }
  return extension;
}

async function parseFile(buffer, { filename, sheetName, headerRow } = {}) {
  const extension = assertFile(buffer, filename);
  const isCsv = extension === '.csv' || /^\s*[^PK]/.test(buffer.subarray(0, 4).toString('latin1')) && !buffer.subarray(0, 2).equals(Buffer.from('PK'));
  if (isCsv) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    return { format: 'csv', sheets: [tableToSheet(sheetName || 'Sheet1', splitCsv(text), headerRow)] };
  }
  if (!buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    fail('File is not a valid .xlsx or .csv file.', 'IMPORT_FORMAT_UNSUPPORTED');
  }
  const book = new Excel.Workbook();
  try { await book.xlsx.load(buffer); } catch { fail('Workbook is malformed or password-protected.', 'IMPORT_XLSX_INVALID'); }
  if (!book.worksheets.length) fail('Workbook contains no worksheets.', 'IMPORT_EMPTY');
  if (book.worksheets.length > MAX_SHEETS) fail(`Workbook exceeds ${MAX_SHEETS} worksheets.`, 'IMPORT_TOO_MANY_SHEETS');
  const selected = sheetName
    ? book.worksheets.find((sheet) => sheet.name === sheetName)
    : book.worksheets[0];
  if (!selected) fail(`Worksheet "${sheetName}" was not found.`, 'IMPORT_SHEET_NOT_FOUND');
  const table = [];
  selected.eachRow({ includeEmpty: false }, (row) => {
    const values = [];
    const last = Math.min(row.cellCount, MAX_COLUMNS + 1);
    for (let column = 1; column <= last; column += 1) values.push(cellValue(row.getCell(column)));
    table[row.number - 1] = values;
  });
  for (let index = 0; index < table.length; index += 1) if (!table[index]) table[index] = [];
  const sheet = tableToSheet(selected.name, table, headerRow);
  return { format: 'xlsx', sheets: [sheet] };
}

module.exports = { parseFile, MAX_BYTES, MAX_ROWS, MAX_COLUMNS };
