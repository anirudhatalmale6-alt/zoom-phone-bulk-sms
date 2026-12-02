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
  const nameIdx = pickColumn(headers, NAME_KEYS);
  const phoneIdx = pickColumn(headers, PHONE_KEYS);
  let dataRows = rows.slice(1);
  const warnings = [];

  let picked;
  if (phoneIdx === -1) {
    // No recognised header: the first row is data. In each row, the cell that is a valid
    // phone number is the phone; the first other non-empty cell is the name.
    dataRows = rows;
    picked = dataRows.map((r) => {
      const cells = r.map((v) => cellText(v).trim());
      let p = cells.findIndex((v) => normalizePhone(v).phone);
      if (p === -1) p = cells.length > 1 ? 1 : 0; // nothing valid: keep it so the user can fix it
      const name = cells.find((v, k) => k !== p && v) || '';
      return { name, raw_phone: cells[p] || '' };
    });
    warnings.push('No "Name" / "Phone Number" header found - picked the phone number and name out of each row. Please check the grid below.');
  } else {
    picked = dataRows.map((r) => ({ name: nameIdx >= 0 ? cellText(r[nameIdx]).trim() : '', raw_phone: cellText(r[phoneIdx]).trim() }));
  }

  const seen = new Set();
  const out = picked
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
