const express = require('express');
const { pool } = require('../db');
const { normalizePhone } = require('../lib/phone');
const { toId } = require('./lists');

const router = express.Router();

// Edit one contact
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad contact id' });
  const sets = [];
  const params = [];
  if (req.body?.name !== undefined) {
    params.push(String(req.body.name).trim().slice(0, 200));
    sets.push(`name = $${params.length}`);
  }
  if (req.body?.phone !== undefined) {
    const { phone, error } = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ error });
    params.push(phone);
    sets.push(`phone = $${params.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(id);
  try {
    const { rows } = await pool.query(
      `UPDATE contacts SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}
       RETURNING id, list_id, name, phone, created_at, updated_at`,
      params,
    );
    if (!rows[0]) return res.status(404).json({ error: 'Contact not found' });
    await pool.query('UPDATE lists SET updated_at = now() WHERE id = $1', [rows[0].list_id]);
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That number is already in this list' });
    throw e;
  }
});

// Delete one contact
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad contact id' });
  const r = await pool.query('DELETE FROM contacts WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Contact not found' });
  res.json({ ok: true });
});

// Delete several contacts at once — an empty id list deletes nothing
router.post('/bulk-delete', async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(toId).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'No contacts selected' });
  const r = await pool.query('DELETE FROM contacts WHERE id = ANY($1::int[])', [ids]);
  res.json({ deleted: r.rowCount });
});

module.exports = router;
