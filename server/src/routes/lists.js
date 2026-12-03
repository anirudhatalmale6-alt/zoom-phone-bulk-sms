const express = require('express');
const { db, NOW } = require('../db');
const { normalizePhone } = require('../lib/phone');

const router = express.Router();

const toId = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Validate + normalise incoming contacts; returns { valid, invalid }. */
function cleanContacts(input) {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  for (const c of Array.isArray(input) ? input : []) {
    const name = String(c?.name ?? '').trim().slice(0, 200);
    const { phone, error } = normalizePhone(c?.phone);
    if (!phone) { invalid.push({ name, phone: c?.phone ?? '', error }); continue; }
    if (seen.has(phone)) { invalid.push({ name, phone, error: 'Duplicate number' }); continue; }
    seen.add(phone);
    valid.push({ name, phone });
  }
  return { valid, invalid };
}

async function insertContacts(t, listId, contacts) {
  let inserted = 0;
  for (const c of contacts) {
    inserted += (await t.run(
      'INSERT INTO contacts (list_id, name, phone) VALUES (?, ?, ?) ON CONFLICT (list_id, phone) DO NOTHING',
      listId, c.name, c.phone,
    )).changes;
  }
  return inserted;
}

const touchList = (t, id) => t.run(`UPDATE lists SET updated_at = ${NOW} WHERE id = ?`, id);

// All lists with contact counts
router.get('/', async (_req, res) => {
  res.json(await db.all(
    `SELECT l.id, l.name, l.created_at, l.updated_at, CAST(COUNT(c.id) AS INTEGER) AS contact_count
       FROM lists l LEFT JOIN contacts c ON c.list_id = l.id
      GROUP BY l.id ORDER BY l.updated_at DESC, l.id DESC`,
  ));
});

// Create a list (optionally with contacts from an import)
router.post('/', async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'List name is required' });
  const { valid, invalid } = cleanContacts(req.body?.contacts);
  const result = await db.tx(async (t) => {
    const list = await t.get('INSERT INTO lists (name) VALUES (?) RETURNING *', name);
    return { list, inserted: await insertContacts(t, list.id, valid) };
  });
  res.status(201).json({ ...result, skipped: invalid });
});

// One list with its contacts
router.get('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  const list = await db.get('SELECT * FROM lists WHERE id = ?', id);
  if (!list) return res.status(404).json({ error: 'List not found' });
  const contacts = await db.all('SELECT id, name, phone, created_at, updated_at FROM contacts WHERE list_id = ? ORDER BY id', id);
  res.json({ ...list, contacts });
});

// Rename a list
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id);
  const name = String(req.body?.name ?? '').trim().slice(0, 200);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  if (!name) return res.status(400).json({ error: 'List name is required' });
  const row = await db.get(`UPDATE lists SET name = ?, updated_at = ${NOW} WHERE id = ? RETURNING *`, name, id);
  if (!row) return res.status(404).json({ error: 'List not found' });
  res.json(row);
});

// Delete a list (and its contacts)
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  const r = await db.run('DELETE FROM lists WHERE id = ?', id);
  if (!r.changes) return res.status(404).json({ error: 'List not found' });
  res.json({ ok: true });
});

// Add contacts to an existing list (single row or a whole import)
router.post('/:id/contacts', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  if (!(await db.get('SELECT 1 AS ok FROM lists WHERE id = ?', id))) return res.status(404).json({ error: 'List not found' });
  const { valid, invalid } = cleanContacts(req.body?.contacts);
  if (!valid.length && invalid.length) return res.status(400).json({ error: invalid[0].error, skipped: invalid });
  const inserted = await db.tx(async (t) => {
    const n = await insertContacts(t, id, valid);
    await touchList(t, id);
    return n;
  });
  res.status(201).json({ inserted, already_in_list: valid.length - inserted, skipped: invalid });
});

module.exports = { router, toId, touchList };
