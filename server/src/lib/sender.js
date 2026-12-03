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
  nextCampaign: () => db.get("SELECT * FROM campaigns WHERE status = 'running' ORDER BY id LIMIT 1"),
  nextRow: (cid) => db.get("SELECT * FROM message_log WHERE campaign_id = ? AND status = 'queued' ORDER BY id LIMIT 1", cid),
  markSending: (id) => db.run(`UPDATE message_log SET status = 'sending', attempts = attempts + 1, updated_at = ${NOW} WHERE id = ? AND status = 'queued'`, id),
  markSent: (mid, sid, id) => db.run(`UPDATE message_log SET status = 'sent', error = NULL, zoom_message_id = ?, zoom_session_id = ?, sent_at = ${NOW}, updated_at = ${NOW} WHERE id = ?`, mid, sid, id),
  markFailed: (status, err, id) => db.run(`UPDATE message_log SET status = ?, error = ?, updated_at = ${NOW} WHERE id = ?`, status, err, id),
  requeue: (id) => db.run(`UPDATE message_log SET status = 'queued', error = NULL, updated_at = ${NOW} WHERE id = ?`, id),
  campaignStatus: async (id) => (await db.get('SELECT status FROM campaigns WHERE id = ?', id))?.status,
  pause: (err, id) => db.run("UPDATE campaigns SET status = 'paused', error = ? WHERE id = ? AND status = 'running'", err, id),
  finish: (id) => db.run(`UPDATE campaigns SET status = 'done', error = NULL, finished_at = ${NOW} WHERE id = ? AND status = 'running'`, id),
};

/** After a restart: anything mid-send is unknown (never auto-resent); running sends are paused. */
async function recover() {
  await db.run(`UPDATE message_log SET status = 'unknown', error = 'The app was restarted while this text was being sent - check the Zoom app before retrying', updated_at = ${NOW} WHERE status = 'sending'`);
  await db.run("UPDATE campaigns SET status = 'paused', error = 'The app was restarted during sending. Click Resume to send the rest.' WHERE status = 'running'");
}

async function processRow(campaign, row) {
  if (!(await q.markSending(row.id)).changes) return; // someone else changed it (cancelled)
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await zoom.sendSms({ sender: campaign.sender, to: row.phone, message: campaign.body });
      await q.markSent(r.messageId, r.sessionId, row.id);
      return;
    } catch (e) {
      const kind = e.kind || 'terminal';
      if (kind === 'retryable' && attempt < MAX_RETRIES) {
        await sleep(e.retryAfterMs || 2000 * 2 ** attempt);
        continue;
      }
      if (kind === 'config') {
        // Same problem for every number: put this one back and pause the whole send.
        await q.requeue(row.id);
        await q.pause(e.message, campaign.id);
        return;
      }
      await q.markFailed(kind === 'ambiguous' ? 'unknown' : 'failed', zoom.scrub(e.message), row.id);
      return;
    }
  }
}

async function loop() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      let campaign;
      try {
        campaign = await q.nextCampaign();
        if (campaign) {
          const row = await q.nextRow(campaign.id);
          if (!row) { await q.finish(campaign.id); continue; }
          await processRow(campaign, row);
          if ((await q.campaignStatus(campaign.id)) === 'running' && DELAY_MS) await sleep(DELAY_MS);
          continue;
        }
      } catch (e) {
        // Database hiccup (e.g. hosted DB reconnecting): wait and carry on rather than stopping the sender.
        console.error('Sender error:', zoom.scrub(e.message));
        await sleep(5000);
        continue;
      }
      await new Promise((r) => { wake = r; setTimeout(r, 5000); });
      wake = null;
    }
  } finally {
    running = false;
  }
}

async function start() {
  await recover();
  loop().catch((e) => console.error('Sender stopped:', zoom.scrub(e.message)));
}

function kick() { if (wake) wake(); }

module.exports = { start, kick, recover };
