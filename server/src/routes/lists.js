const express = require('express');
const { pool } = require('../db');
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

async function insertContacts(client, listId, contacts) {
  if (!contacts.length) return 0;
  let inserted = 0;
  // Insert in chunks to keep the query size sane for big files.
  for (let i = 0; i < contacts.length; i += 500) {
    const chunk = contacts.slice(i, i + 500);
    const params = [];
    const values = chunk.map((c, j) => {
      params.push(listId, c.name, c.phone);
      return `($${j * 3 + 1}, $${j * 3 + 2}, $${j * 3 + 3})`;
    });
    const r = await client.query(
      `INSERT INTO contacts (list_id, name, phone) VALUES ${values.join(',')}
       ON CONFLICT (list_id, phone) DO NOTHING`,
      params,
    );
    inserted += r.rowCount;
  }
  return inserted;
}

// All lists with contact counts
router.get('/', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT l.id, l.name, l.created_at, l.updated_at, COUNT(c.id)::int AS contact_count
       FROM lists l LEFT JOIN contacts c ON c.list_id = l.id
      GROUP BY l.id ORDER BY l.updated_at DESC`,
  );
  res.json(rows);
});

// Create a list (optionally with contacts from an import)
router.post('/', async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'List name is required' });
  const { valid, invalid } = cleanContacts(req.body?.contacts);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('INSERT INTO lists (name) VALUES ($1) RETURNING *', [name]);
    const inserted = await insertContacts(client, rows[0].id, valid);
    await client.query('COMMIT');
    res.status(201).json({ list: rows[0], inserted, skipped: invalid });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// One list with its contacts
router.get('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  const l = await pool.query('SELECT * FROM lists WHERE id = $1', [id]);
  if (!l.rows[0]) return res.status(404).json({ error: 'List not found' });
  const c = await pool.query(
    'SELECT id, name, phone, created_at, updated_at FROM contacts WHERE list_id = $1 ORDER BY id',
    [id],
  );
  res.json({ ...l.rows[0], contacts: c.rows });
});

// Rename a list
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id);
  const name = String(req.body?.name ?? '').trim().slice(0, 200);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  if (!name) return res.status(400).json({ error: 'List name is required' });
  const { rows } = await pool.query(
    'UPDATE lists SET name = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [name, id],
  );
  if (!rows[0]) return res.status(404).json({ error: 'List not found' });
  res.json(rows[0]);
});

// Delete a list (and its contacts)
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  const r = await pool.query('DELETE FROM lists WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'List not found' });
  res.json({ ok: true });
});

// Add contacts to an existing list (single row or a whole import)
router.post('/:id/contacts', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad list id' });
  const exists = await pool.query('SELECT 1 FROM lists WHERE id = $1', [id]);
  if (!exists.rowCount) return res.status(404).json({ error: 'List not found' });
  const { valid, invalid } = cleanContacts(req.body?.contacts);
  if (!valid.length && invalid.length) {
    return res.status(400).json({ error: invalid[0].error, skipped: invalid });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await insertContacts(client, id, valid);
    await client.query('UPDATE lists SET updated_at = now() WHERE id = $1', [id]);
    await client.query('COMMIT');
    const already = valid.length - inserted;
    res.status(201).json({ inserted, already_in_list: already, skipped: invalid });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

module.exports = { router, toId };
