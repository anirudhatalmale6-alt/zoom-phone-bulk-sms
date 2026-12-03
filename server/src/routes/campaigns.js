const express = require('express');
const { db, NOW, getSetting } = require('../db');
const { toId } = require('./lists');
const { normalizePhone } = require('../lib/phone');
const zoom = require('../lib/zoom');
const sender = require('../lib/sender');

const router = express.Router();

const sumIf = (cond) => `CAST(COALESCE(SUM(CASE WHEN ${cond} THEN 1 ELSE 0 END), 0) AS INTEGER)`;
const COUNTS_SQL = `
  SELECT CAST(COUNT(*) AS INTEGER) AS total,
         ${sumIf("status = 'sent'")} AS sent,
         ${sumIf("status = 'failed'")} AS failed,
         ${sumIf("status = 'unknown'")} AS unknown,
         ${sumIf("status IN ('queued','sending')")} AS pending,
         ${sumIf("status = 'cancelled'")} AS cancelled
    FROM message_log WHERE campaign_id = ?`;

const withCounts = async (c) => ({ ...c, ...(await db.get(COUNTS_SQL, c.id)) });
const getCampaign = (id) => db.get('SELECT * FROM campaigns WHERE id = ?', id);

// Past sends, newest first
router.get('/', async (_req, res) => {
  const rows = await db.all('SELECT * FROM campaigns ORDER BY id DESC LIMIT 100');
  res.json(await Promise.all(rows.map(withCounts)));
});

// Start a send: one queued message_log row per number in the list
router.post('/', async (req, res) => {
  const listId = toId(req.body?.list_id);
  const body = String(req.body?.message ?? '').trim();
  if (!listId) return res.status(400).json({ error: 'Choose a list' });
  if (!body) return res.status(400).json({ error: 'Type a message' });
  if (body.length > 1600) return res.status(400).json({ error: 'Message is too long (max 1600 characters)' });
  const st = zoom.status();
  if (!st.connected) return res.status(400).json({ error: 'Connect Zoom first' });
  const senderNumber = normalizePhone(getSetting('sender_number') || st.sender).phone;
  if (!senderNumber) return res.status(400).json({ error: 'Set the Zoom number to send from first' });
  const list = await db.get('SELECT * FROM lists WHERE id = ?', listId);
  if (!list) return res.status(404).json({ error: 'List not found' });
  const contacts = await db.all('SELECT id, phone FROM contacts WHERE list_id = ? ORDER BY id', listId);
  if (!contacts.length) return res.status(400).json({ error: 'That list has no numbers' });

  const campaign = await db.tx(async (t) => {
    const c = await t.get('INSERT INTO campaigns (list_id, list_name, body, sender) VALUES (?, ?, ?, ?) RETURNING *', listId, list.name, body, senderNumber);
    for (const k of contacts) {
      await t.run("INSERT INTO message_log (campaign_id, contact_id, list_id, phone, body, status) VALUES (?, ?, ?, ?, ?, 'queued')", c.id, k.id, listId, k.phone, body);
    }
    return c;
  });
  sender.kick();
  res.status(201).json(await withCounts(campaign));
});

// One send with every number's status
router.get('/:id', async (req, res) => {
  const id = toId(req.params.id);
  const c = id && await getCampaign(id);
  if (!c) return res.status(404).json({ error: 'Send not found' });
  const rows = await db.all('SELECT id, phone, status, error, attempts, sent_at, updated_at FROM message_log WHERE campaign_id = ? ORDER BY id', id);
  res.json({ ...(await withCounts(c)), rows });
});

async function setStatus(req, res, fn) {
  const id = toId(req.params.id);
  const c = id && await getCampaign(id);
  if (!c) return res.status(404).json({ error: 'Send not found' });
  const err = await fn(c);
  if (err) return res.status(400).json({ error: err });
  sender.kick();
  res.json(await withCounts(await getCampaign(id)));
}

// Re-send only the numbers that failed (and, if asked, the "unknown" ones)
router.post('/:id/retry', (req, res) => setStatus(req, res, async (c) => {
  if (c.status === 'running') return 'This send is still running';
  const statuses = req.body?.include_unknown ? ['failed', 'unknown'] : ['failed'];
  const r = await db.run(`UPDATE message_log SET status = 'queued', error = NULL, updated_at = ${NOW} WHERE campaign_id = ? AND status IN (${statuses.map(() => '?').join(',')})`, c.id, ...statuses);
  if (!r.changes) return 'Nothing to retry';
  await db.run("UPDATE campaigns SET status = 'running', error = NULL, finished_at = NULL WHERE id = ?", c.id);
  return null;
}));

// Continue a paused send
router.post('/:id/resume', (req, res) => setStatus(req, res, async (c) => {
  if (c.status !== 'paused') return 'This send is not paused';
  if (!zoom.status().connected) return 'Connect Zoom first';
  await db.run("UPDATE campaigns SET status = 'running', error = NULL WHERE id = ?", c.id);
  return null;
}));

// Stop: numbers not sent yet are cancelled (the one being sent right now finishes)
router.post('/:id/cancel', (req, res) => setStatus(req, res, async (c) => {
  if (!['running', 'paused'].includes(c.status)) return 'This send is already finished';
  await db.tx(async (t) => {
    await t.run(`UPDATE message_log SET status = 'cancelled', updated_at = ${NOW} WHERE campaign_id = ? AND status = 'queued'`, c.id);
    await t.run(`UPDATE campaigns SET status = 'cancelled', finished_at = ${NOW} WHERE id = ?`, c.id);
  });
  return null;
}));

module.exports = router;
