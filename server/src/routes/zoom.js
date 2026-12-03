const express = require('express');
const zoom = require('../lib/zoom');
const { setSetting } = require('../db');
const { normalizePhone } = require('../lib/phone');

const router = express.Router();

router.get('/status', (_req, res) => res.json(zoom.status()));

// URL of Zoom's login/consent page
router.post('/connect', async (req, res) => {
  if (!zoom.isConfigured()) return res.status(400).json({ error: 'Enter your Zoom Client ID and Client Secret first' });
  res.json({ url: await zoom.authorizeUrl(Number(process.env.PORT || 4000)) });
});

// Fallback: paste the code shown on the return page
router.post('/code', async (req, res) => {
  const code = String(req.body?.code ?? '').trim();
  if (!code) return res.status(400).json({ error: 'Paste the code first' });
  try {
    await zoom.exchangeCode(code);
    res.json(zoom.status());
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Save the General app's Client ID + Secret (stored only in the local database)
router.post('/credentials', async (req, res) => {
  const id = String(req.body?.client_id ?? '').trim();
  const secret = String(req.body?.client_secret ?? '').trim();
  if (!/^[A-Za-z0-9_-]{8,}$/.test(id)) return res.status(400).json({ error: 'That Client ID does not look right' });
  if (!/^[A-Za-z0-9_-]{8,}$/.test(secret)) return res.status(400).json({ error: 'That Client Secret does not look right' });
  await zoom.saveCredentials(id, secret);
  res.json(zoom.status());
});

// Re-read who is connected and their SMS numbers (no reconnect needed)
router.post('/refresh', async (_req, res) => {
  if (!zoom.status().connected) return res.status(400).json({ error: 'Connect Zoom first' });
  await zoom.loadProfile();
  res.json(zoom.status());
});

router.post('/disconnect', async (_req, res) => { await zoom.disconnect(); res.json(zoom.status()); });

router.post('/sender', async (req, res) => {
  const { phone, error } = normalizePhone(req.body?.number);
  if (!phone) return res.status(400).json({ error });
  await setSetting('sender_number', phone);
  res.json(zoom.status());
});

// Browser lands here from the return page: http://localhost:PORT/oauth/callback?code=...&state=...
async function oauthCallback(req, res) {
  const { code, state } = req.query;
  const back = (q) => res.redirect(`/?${new URLSearchParams(q)}`);
  if (!code) return back({ zoom: 'error', msg: 'Zoom did not send a code' });
  if (!zoom.checkState(state)) return back({ zoom: 'error', msg: 'This Zoom login link expired. Click Connect Zoom again.' });
  try {
    await zoom.exchangeCode(code);
    back({ zoom: 'connected' });
  } catch (e) {
    back({ zoom: 'error', msg: e.message });
  }
}

module.exports = { router, oauthCallback };
