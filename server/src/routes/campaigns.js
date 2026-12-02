const express = require('express');
const { db, NOW, getSetting } = require('../db');
const { toId } = require('./lists');
const { normalizePhone } = require('../lib/phone');
const zoom = require('../lib/zoom');
const sender = require('../lib/sender');

const router = express.Router();

const counts = db.prepare(`
  SELECT COUNT(*) AS total,
         SUM(status = 'sent') AS sent,
         SUM(status = 'failed') AS failed,
         SUM(status = 'unknown') AS unknown,
         SUM(status IN ('queued','sending')) AS pending,
         SUM(status = 'cancelled') AS cancelled
    FROM message_log WHERE campaign_id = ?`);

const withCounts = (c) => {
  const n = counts.get(c.id);
  return { ...c, total: n.total || 0, sent: n.sent || 0, failed: n.failed || 0, unknown: n.unknown || 0, pending: n.pending || 0, cancelled: n.cancelled || 0 };
};

// Past sends, newest first
router.get('/', (_req, res) => {
  res.json(db.prepare('SELECT * FROM campaigns ORDER BY id DESC LIMIT 100').all().map(withCounts));
});

// Start a send: one queued message_log row per number in the list
router.post('/', (req, res) => {
  const listId = toId(req.body?.list_id);
  const body = String(req.body?.message ?? '').trim();
  if (!listId) return res.status(400).json({ error: 'Choose a list' });
  if (!body) return res.status(400).json({ error: 'Type a message' });
  if (body.length > 1600) return res.status(400).json({ error: 'Message is too long (max 1600 characters)' });
  const st = zoom.status();
  if (!st.connected) return res.status(400).json({ error: 'Connect Zoom first' });
  const senderNumber = normalizePhone(getSetting('sender_number') || st.sender).phone;
  if (!senderNumber) return res.status(400).json({ error: 'Set the Zoom number to send from first' });
  const list = db.prepare('SELECT * FROM lists WHERE id = ?').get(listId);
  if (!list) return res.status(404).json({ error: 'List not found' });
  const contacts = db.prepare('SELECT id, phone FROM contacts WHERE list_id = ? ORDER BY id').all(listId);
  if (!contacts.length) return res.status(400).json({ error: 'That list has no numbers' });

  const campaign = db.transaction(() => {
    const c = db.prepare('INSERT INTO campaigns (list_id, list_name, body, sender) VALUES (?, ?, ?, ?) RETURNING *')
      .get(listId, list.name, body, senderNumber);
    const ins = db.prepare("INSERT INTO message_log (campaign_id, contact_id, list_id, phone, body, status) VALUES (?, ?, ?, ?, ?, 'queued')");
    for (const k of contacts) ins.run(c.id, k.id, listId, k.phone, body);
    return c;
  })();
  sender.kick();
  res.status(201).json(withCounts(campaign));
});

// One send with every number's status
router.get('/:id', (req, res) => {
  const id = toId(req.params.id);
  const c = id && db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c) return res.status(404).json({ error: 'Send not found' });
  const rows = db.prepare('SELECT id, phone, status, error, attempts, sent_at, updated_at FROM message_log WHERE campaign_id = ? ORDER BY id').all(id);
  res.json({ ...withCounts(c), rows });
});

function setStatus(req, res, fn) {
  const id = toId(req.params.id);
  const c = id && db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c) return res.status(404).json({ error: 'Send not found' });
  const err = fn(c);
  if (err) return res.status(400).json({ error: err });
  sender.kick();
  res.json(withCounts(db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id)));
}

// Re-send only the numbers that failed (and, if asked, the "unknown" ones)
router.post('/:id/retry', (req, res) => setStatus(req, res, (c) => {
  if (c.status === 'running') return 'This send is still running';
  const statuses = req.body?.include_unknown ? ['failed', 'unknown'] : ['failed'];
  const r = db.prepare(`UPDATE message_log SET status = 'queued', error = NULL, updated_at = ${NOW} WHERE campaign_id = ? AND status IN (${statuses.map(() => '?').join(',')})`).run(c.id, ...statuses);
  if (!r.changes) return 'Nothing to retry';
  db.prepare("UPDATE campaigns SET status = 'running', error = NULL, finished_at = NULL WHERE id = ?").run(c.id);
  return null;
}));

// Continue a paused send
router.post('/:id/resume', (req, res) => setStatus(req, res, (c) => {
  if (c.status !== 'paused') return 'This send is not paused';
  if (!zoom.status().connected) return 'Connect Zoom first';
  db.prepare("UPDATE campaigns SET status = 'running', error = NULL WHERE id = ?").run(c.id);
  return null;
}));

// Stop: numbers not sent yet are cancelled (the one being sent right now finishes)
router.post('/:id/cancel', (req, res) => setStatus(req, res, (c) => {
  if (!['running', 'paused'].includes(c.status)) return 'This send is already finished';
  db.transaction(() => {
    db.prepare(`UPDATE message_log SET status = 'cancelled', updated_at = ${NOW} WHERE campaign_id = ? AND status = 'queued'`).run(c.id);
    db.prepare(`UPDATE campaigns SET status = 'cancelled', finished_at = ${NOW} WHERE id = ?`).run(c.id);
  })();
  return null;
}));

module.exports = router;
