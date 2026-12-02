const Papa = require('papaparse');
const ExcelJS = require('exceljs');
const { normalizePhone } = require('./phone');

const NAME_KEYS = ['name', 'full name', 'fullname', 'contact', 'contact name', 'first name'];
const PHONE_KEYS = ['phone number', 'phone', 'mobile', 'mobile number', 'cell', 'cell phone', 'number', 'phone_number', 'phonenumber'];

function pickColumn(headers, candidates) {
  const norm = headers.map((h) => String(h ?? '').trim().toLowerCase());
  for (const c of candidates) {
    const i = norm.indexOf(c);
    if (i !== -1) return i;
  }
  return -1;
}

function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.text != null) return String(v.text);           // rich text / hyperlink
    if (v.result != null) return String(v.result);       // formula
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
  }
  return String(v);
}

async function readRows(buffer, filename) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = buffer.toString('utf8').replace(/^﻿/, '');
    const res = Papa.parse(text, { skipEmptyLines: 'greedy' });
    return res.data;
  }
  if (lower.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(row.getCell(c).value));
      rows.push(vals);
    });
    return rows;
  }
  const err = new Error('Unsupported file type. Please upload a .csv or .xlsx file.');
  err.status = 400;
  throw err;
}

/**
 * Parse an uploaded CSV/XLSX into [{ name, phone, raw_phone, error }].
 * Duplicates (same normalised phone) are flagged, not dropped, so the user can see them.
 */
async function parseContactsFile(buffer, filename) {
  const rows = await readRows(buffer, filename);
  if (!rows.length) return { rows: [], warnings: ['The file is empty.'] };

  const headers = rows[0];
  let nameIdx = pickColumn(headers, NAME_KEYS);
  let phoneIdx = pickColumn(headers, PHONE_KEYS);
  let dataRows = rows.slice(1);
  const warnings = [];

  if (phoneIdx === -1) {
    // No recognised header: assume the first row is data, column A = name, B = phone.
    nameIdx = 0;
    phoneIdx = 1;
    dataRows = rows;
    warnings.push('No "Name" / "Phone Number" header found - assumed column A is Name and column B is Phone Number.');
  }

  const seen = new Set();
  const out = dataRows
    .map((r) => ({ name: nameIdx >= 0 ? cellText(r[nameIdx]).trim() : '', raw_phone: cellText(r[phoneIdx]).trim() }))
    .filter((r) => r.name || r.raw_phone)
    .map((r) => {
      const { phone, error } = normalizePhone(r.raw_phone);
      let err = error;
      if (phone && seen.has(phone)) err = 'Duplicate number in this file';
      if (phone) seen.add(phone);
      return { name: r.name, phone: phone || r.raw_phone, raw_phone: r.raw_phone, error: err };
    });

  return { rows: out, warnings };
}

module.exports = { parseContactsFile };
