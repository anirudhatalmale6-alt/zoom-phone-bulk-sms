// Background sender: works through queued message_log rows one at a time.
// Each row's status is written BEFORE the Zoom call ('sending') and right after it,
// so a crash or restart can never cause a silent double send.
const { db, NOW } = require('../db');
const zoom = require('./zoom');

const DELAY_MS = Math.max(0, Number(process.env.SEND_DELAY_MS ?? 1000)); // pause between texts
const MAX_RETRIES = 3; // for rate limits / Zoom server errors only

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false;
let wake = null;

const q = {
  nextCampaign: db.prepare("SELECT * FROM campaigns WHERE status = 'running' ORDER BY id LIMIT 1"),
  nextRow: db.prepare("SELECT * FROM message_log WHERE campaign_id = ? AND status = 'queued' ORDER BY id LIMIT 1"),
  markSending: db.prepare(`UPDATE message_log SET status = 'sending', attempts = attempts + 1, updated_at = ${NOW} WHERE id = ? AND status = 'queued'`),
  markSent: db.prepare(`UPDATE message_log SET status = 'sent', error = NULL, zoom_message_id = ?, zoom_session_id = ?, sent_at = ${NOW}, updated_at = ${NOW} WHERE id = ?`),
  markFailed: db.prepare(`UPDATE message_log SET status = ?, error = ?, updated_at = ${NOW} WHERE id = ?`),
  requeue: db.prepare(`UPDATE message_log SET status = 'queued', error = ?, updated_at = ${NOW} WHERE id = ?`),
  campaignStatus: db.prepare('SELECT status FROM campaigns WHERE id = ?'),
  pause: db.prepare("UPDATE campaigns SET status = 'paused', error = ? WHERE id = ? AND status = 'running'"),
  finish: db.prepare(`UPDATE campaigns SET status = 'done', error = NULL, finished_at = ${NOW} WHERE id = ? AND status = 'running'`),
};

/** After a restart: anything mid-send is unknown (never auto-resent); running sends are paused. */
function recover() {
  db.prepare(`UPDATE message_log SET status = 'unknown', error = 'The app was closed while this text was being sent - check the Zoom app before retrying', updated_at = ${NOW} WHERE status = 'sending'`).run();
  db.prepare("UPDATE campaigns SET status = 'paused', error = 'The app was closed during sending. Click Resume to send the rest.' WHERE status = 'running'").run();
}

async function processRow(campaign, row) {
  if (!q.markSending.run(row.id).changes) return; // someone else changed it (cancelled)
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await zoom.sendSms({ sender: campaign.sender, to: row.phone, message: campaign.body });
      q.markSent.run(r.messageId, r.sessionId, row.id);
      return;
    } catch (e) {
      const kind = e.kind || 'terminal';
      if (kind === 'retryable' && attempt < MAX_RETRIES) {
        await sleep(e.retryAfterMs || 2000 * 2 ** attempt);
        continue;
      }
      if (kind === 'config') {
        // Same problem for every number: put this one back and pause the whole send.
        q.requeue.run(null, row.id);
        q.pause.run(e.message, campaign.id);
        return;
      }
      q.markFailed.run(kind === 'ambiguous' ? 'unknown' : 'failed', zoom.scrub(e.message), row.id);
      return;
    }
  }
}

async function loop() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const campaign = q.nextCampaign.get();
      if (!campaign) {
        await new Promise((r) => { wake = r; setTimeout(r, 5000); });
        wake = null;
        continue;
      }
      const row = q.nextRow.get(campaign.id);
      if (!row) { q.finish.run(campaign.id); continue; }
      await processRow(campaign, row);
      if (q.campaignStatus.get(campaign.id)?.status === 'running' && DELAY_MS) await sleep(DELAY_MS);
    }
  } finally {
    running = false;
  }
}

function start() {
  recover();
  loop().catch((e) => console.error('Sender stopped:', zoom.scrub(e.message)));
}

function kick() { if (wake) wake(); }

module.exports = { start, kick, recover };
