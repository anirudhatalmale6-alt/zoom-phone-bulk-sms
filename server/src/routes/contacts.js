const express = require('express');
const { db, NOW } = require('../db');
const { normalizePhone } = require('../lib/phone');
const { toId, touchList } = require('./lists');

const router = express.Router();

// Edit one contact
router.patch('/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad contact id' });
  const sets = [];
  const params = [];
  if (req.body?.name !== undefined) {
    params.push(String(req.body.name).trim().slice(0, 200));
    sets.push('name = ?');
  }
  if (req.body?.phone !== undefined) {
    const { phone, error } = normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ error });
    params.push(phone);
    sets.push('phone = ?');
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const row = db.prepare(
      `UPDATE contacts SET ${sets.join(', ')}, updated_at = ${NOW} WHERE id = ?
       RETURNING id, list_id, name, phone, created_at, updated_at`,
    ).get(...params, id);
    if (!row) return res.status(404).json({ error: 'Contact not found' });
    touchList.run(row.list_id);
    res.json(row);
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That number is already in this list' });
    throw e;
  }
});

// Delete one contact
router.delete('/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad contact id' });
  const r = db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
  if (!r.changes) return res.status(404).json({ error: 'Contact not found' });
  res.json({ ok: true });
});

// Delete several contacts at once — an empty id list deletes nothing
router.post('/bulk-delete', (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(toId).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'No contacts selected' });
  const del = db.prepare('DELETE FROM contacts WHERE id = ?');
  const deleted = db.transaction(() => ids.reduce((n, i) => n + del.run(i).changes, 0))();
  res.json({ deleted });
});

module.exports = router;
