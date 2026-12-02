const { parsePhoneNumberFromString } = require('libphonenumber-js');

const DEFAULT_COUNTRY = (process.env.DEFAULT_COUNTRY || 'US').toUpperCase();

/**
 * Normalise a phone number to E.164 (+14155550123).
 * Returns { phone, error } — phone is null when the number is not valid.
 */
function normalizePhone(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return { phone: null, error: 'Phone number is empty' };
  // Excel sometimes stores numbers as 1.4155550123E10 or 14155550123.0
  let cleaned = input;
  if (/^\d+(\.0+)?$/.test(cleaned)) cleaned = cleaned.replace(/\.0+$/, '');
  if (/^\d+\.\d+e\+?\d+$/i.test(cleaned)) cleaned = BigInt(Math.round(Number(cleaned))).toString();
  const parsed = parsePhoneNumberFromString(cleaned, DEFAULT_COUNTRY);
  if (!parsed || !parsed.isValid()) return { phone: null, error: `"${input}" is not a valid phone number` };
  return { phone: parsed.number, error: null };
}

module.exports = { normalizePhone, DEFAULT_COUNTRY };
