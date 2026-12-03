// Zoom OAuth (General app, user-managed) + Zoom Phone SMS sending.
// Tokens live only in the local SQLite settings table and are never sent to the browser.
const crypto = require('crypto');
const { getSetting, setSetting } = require('../db');

const OAUTH_BASE = (process.env.ZOOM_OAUTH_BASE || 'https://zoom.us').replace(/\/$/, '');
const API_BASE = (process.env.ZOOM_API_BASE || 'https://api.zoom.us/v2').replace(/\/$/, '');
const DEFAULT_REDIRECT = 'https://anirudhatalmale6-alt.github.io/zoom-connect/';
const TIMEOUT_MS = Number(process.env.ZOOM_TIMEOUT_MS || 20000);

// Entered on the Send screen (saved locally) or set in .env.
const clientId = () => (getSetting('zoom_client_id') || process.env.ZOOM_CLIENT_ID || '').trim();
const clientSecret = () => (getSetting('zoom_client_secret') || process.env.ZOOM_CLIENT_SECRET || '').trim();

async function saveCredentials(id, secret) {
  await setSetting('zoom_client_id', String(id).trim());
  await setSetting('zoom_client_secret', String(secret).trim());
  await disconnect(); // tokens from another app are no longer valid
}
const redirectUri = () => (process.env.ZOOM_REDIRECT_URL || DEFAULT_REDIRECT).trim();
const isConfigured = () => !!(clientId() && clientSecret());

/** Remove anything secret-looking from text before it is logged or shown. */
function scrub(text) {
  let s = String(text ?? '');
  for (const secret of [clientSecret(), getSetting('zoom_access_token'), getSetting('zoom_refresh_token')]) {
    if (secret && secret.length > 6) s = s.split(secret).join('***');
  }
  return s.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/g, '$1 ***').slice(0, 500);
}

class ZoomError extends Error {
  constructor(message, { status = null, code = null, kind = 'terminal' } = {}) {
    super(scrub(message));
    this.status = status;
    this.zoomCode = code;
    this.kind = kind; // config | terminal | retryable | ambiguous
  }
}

// PUBLIC_URL (e.g. https://sms.example.com) is set when the app is hosted; the return page then
// forwards Zoom's code to that site instead of to localhost.
function publicUrl() {
  const u = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(u) ? u : '';
}

async function authorizeUrl(port) {
  const rand = crypto.randomBytes(12).toString('hex');
  const site = publicUrl();
  const state = site ? `${rand}~${Buffer.from(site).toString('base64url')}` : `${rand}.${port}`;
  await setSetting('zoom_oauth_state', JSON.stringify({ state, at: Date.now() }));
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId(), redirect_uri: redirectUri(), state });
  return `${OAUTH_BASE}/oauth/authorize?${q}`;
}

/** True when `state` is the one we generated in the last 15 minutes. Empty state is allowed only for the manual paste path. */
function checkState(state) {
  let saved = null;
  try { saved = JSON.parse(getSetting('zoom_oauth_state') || 'null'); } catch { /* ignore */ }
  if (!saved || Date.now() - saved.at > 15 * 60 * 1000) return false;
  const a = Buffer.from(String(state || ''));
  const b = Buffer.from(saved.state);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function tokenRequest(params) {
  const basic = Buffer.from(`${clientId()}:${clientSecret()}`).toString('base64');
  let res;
  try {
    res = await fetch(`${OAUTH_BASE}/oauth/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new ZoomError(`Could not reach Zoom: ${e.message}`, { kind: 'retryable' });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new ZoomError(`Zoom login failed: ${body.reason || body.error_description || body.error || `HTTP ${res.status}`}`, { status: res.status, kind: 'config' });
  }
  // Save the rotated refresh token first: Zoom has already invalidated the old one.
  if (body.refresh_token) await setSetting('zoom_refresh_token', body.refresh_token);
  await setSetting('zoom_access_token', body.access_token);
  await setSetting('zoom_token_expires', Date.now() + (Number(body.expires_in || 3600) - 120) * 1000);
  if (body.scope) await setSetting('zoom_scopes', body.scope);
  return body.access_token;
}

async function exchangeCode(code) {
  if (!isConfigured()) throw new ZoomError('Enter your Zoom Client ID and Client Secret first', { kind: 'config' });
  await tokenRequest({ grant_type: 'authorization_code', code: String(code).trim(), redirect_uri: redirectUri() });
  await setSetting('zoom_oauth_state', null);
  await loadProfile();
}

let refreshing = null;
async function accessToken({ force = false } = {}) {
  const token = getSetting('zoom_access_token');
  const expires = Number(getSetting('zoom_token_expires') || 0);
  if (token && !force && Date.now() < expires) return token;
  const refresh = getSetting('zoom_refresh_token');
  if (!refresh) throw new ZoomError('Zoom is not connected. Click "Connect Zoom" first.', { kind: 'config' });
  // Only one refresh at a time: Zoom invalidates the old refresh token as soon as it is used.
  if (!refreshing) {
    refreshing = tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh })
      .catch(async (e) => {
        if (e.kind === 'config') await disconnect(); // refresh token revoked/expired: user must reconnect
        throw new ZoomError('Zoom connection expired. Click "Connect Zoom" again.', { kind: 'config' });
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function api(method, path, body) {
  const call = async (token) => fetch(`${API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let res = await call(await accessToken());
  if (res.status === 401) res = await call(await accessToken({ force: true }));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { res, data, text };
}

/** Who is connected + which phone numbers they can text from (best effort: depends on the app's scopes). */
async function loadProfile() {
  const notes = [];
  try {
    const { res, data } = await api('GET', '/users/me');
    if (res.ok && data) await setSetting('zoom_user', [data.first_name, data.last_name].filter(Boolean).join(' ') || data.email || '');
    else notes.push(`user: ${data?.message || res.status}`);
  } catch (e) { notes.push(`user: ${e.message}`); }
  const nums = new Set();
  try {
    const { res, data } = await api('GET', '/phone/users/me');
    if (res.ok && data?.phone_numbers) data.phone_numbers.forEach((p) => p.number && nums.add(p.number));
    else notes.push(`phone user: ${data?.message || res.status}`);
  } catch (e) { notes.push(`phone user: ${e.message}`); }
  // Fallback with only SMS scopes: the numbers this user has texted from (session owner side).
  try {
    const { res, data } = await api('GET', '/phone/users/me/sms/sessions?page_size=50');
    if (res.ok && Array.isArray(data?.sms_sessions)) {
      for (const sess of data.sms_sessions) {
        for (const p of sess.participants || []) {
          if (p.is_session_owner && p.phone_number) nums.add(p.phone_number.startsWith('+') ? p.phone_number : `+${p.phone_number}`);
        }
      }
      if (!data.sms_sessions.length) notes.push('sms sessions: none for this user');
    } else notes.push(`sms sessions: ${data?.message || res.status}`);
  } catch (e) { notes.push(`sms sessions: ${e.message}`); }
  await setSetting('zoom_numbers', JSON.stringify([...nums]));
  if (!getSetting('sender_number') && nums.size) await setSetting('sender_number', [...nums][0]);
  await setSetting('zoom_profile_notes', scrub(notes.join(' | ')) || null);
}

async function disconnect() {
  for (const k of ['zoom_access_token', 'zoom_refresh_token', 'zoom_token_expires', 'zoom_scopes', 'zoom_user', 'zoom_numbers', 'zoom_profile_notes']) await setSetting(k, null);
}

function status() {
  let numbers = [];
  try { numbers = JSON.parse(getSetting('zoom_numbers') || '[]'); } catch { /* ignore */ }
  return {
    configured: isConfigured(),
    client_id: clientId() ? `${clientId().slice(0, 4)}…${clientId().slice(-3)}` : '',
    connected: !!getSetting('zoom_refresh_token'),
    user: getSetting('zoom_user') || '',
    numbers,
    sender: getSetting('sender_number') || (process.env.ZOOM_SENDER_NUMBER || '').trim(),
    redirect: redirectUri(),
    profile_notes: getSetting('zoom_profile_notes') || '',
  };
}

/**
 * Send one SMS to one number (one request per recipient, so nobody is put in a group text).
 * Resolves { messageId, sessionId } or throws ZoomError with kind:
 *   config     - stop the whole send (not connected, missing scope, bad sender)
 *   retryable  - safe to try again later (rate limit, Zoom 5xx, network down before sending)
 *   ambiguous  - may or may not have been sent (timeout) - never retried automatically
 *   terminal   - this number failed (invalid / opted out / etc.)
 */
async function sendSms({ sender, to, message }) {
  let r;
  try {
    r = await api('POST', '/phone/sms/messages', {
      message,
      sender: { phone_number: sender },
      to_members: [{ phone_number: to }],
    });
  } catch (e) {
    if (e instanceof ZoomError) throw e;
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new ZoomError(timedOut ? 'No answer from Zoom (timed out) - it may or may not have been sent' : `Network error: ${e.message}`, { kind: timedOut ? 'ambiguous' : 'retryable' });
  }
  const { res, data, text } = r;
  if (res.ok) return { messageId: data?.message_id ?? null, sessionId: data?.session_id ?? null };
  const msg = data?.message || text || `HTTP ${res.status}`;
  let kind = 'terminal';
  if (res.status === 429 || res.status >= 500) kind = 'retryable';
  // Account / setup problems are the same for every number: pause the send instead of failing each one.
  const SETUP_CODES = {
    7017: 'SMS is turned off for this Zoom user or account. In Zoom: Admin > Phone System Management > account and user Policy > SMS (also allow third-party apps/API).',
    7639: 'This number does not belong to the Zoom user you connected. Connect Zoom with the user who owns the number.',
    7642: 'This number is not an SMS number of the connected Zoom user (or is not in your SMS campaign).',
  };
  const hint = SETUP_CODES[data?.code];
  if (hint || res.status === 401 || res.status === 403 || /scope|access token|does not belong|not.*(enabled|authorized|permission)/i.test(msg)) kind = 'config';
  const err = new ZoomError(`${msg}${data?.code ? ` (Zoom code ${data.code})` : ''}${hint ? ` - ${hint}` : ''}`, { status: res.status, code: data?.code ?? null, kind });
  const ra = Number(res.headers.get('retry-after'));
  if (Number.isFinite(ra) && ra > 0) err.retryAfterMs = ra * 1000;
  throw err;
}

module.exports = { saveCredentials, authorizeUrl, checkState, exchangeCode, disconnect, status, sendSms, isConfigured, scrub, ZoomError, loadProfile };
