const express = require('express');
const { db, NOW, isUniqueViolation } = require('../db');
const { normalizePhone } = require('../lib/phone');
const { toId, touchList } = require('./lists');

const router = express.Router();

// Edit one contact
router.patch('/:id', async (req, res) => {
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
    const row = await db.get(
      `UPDATE contacts SET ${sets.join(', ')}, updated_at = ${NOW} WHERE id = ?
       RETURNING id, list_id, name, phone, created_at, updated_at`,
      ...params, id,
    );
    if (!row) return res.status(404).json({ error: 'Contact not found' });
    await touchList(db, row.list_id);
    res.json(row);
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(409).json({ error: 'That number is already in this list' });
    throw e;
  }
});

// Delete one contact
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Bad contact id' });
  const r = await db.run('DELETE FROM contacts WHERE id = ?', id);
  if (!r.changes) return res.status(404).json({ error: 'Contact not found' });
  res.json({ ok: true });
});

// Delete several contacts at once — an empty id list deletes nothing
router.post('/bulk-delete', async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(toId).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'No contacts selected' });
  const deleted = await db.tx(async (t) => {
    let n = 0;
    for (const i of ids) n += (await t.run('DELETE FROM contacts WHERE id = ?', i)).changes;
    return n;
  });
  res.json({ deleted });
});

module.exports = router;
