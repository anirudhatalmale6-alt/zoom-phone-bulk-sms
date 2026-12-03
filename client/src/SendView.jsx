import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

// GSM-7 characters (standard SMS alphabet). Anything else makes the text "Unicode" (70 chars per part).
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€';
function smsParts(text) {
  if (!text) return { chars: 0, parts: 0, unicode: false };
  const unicode = [...text].some((ch) => !GSM.includes(ch));
  // Unicode texts are counted in UTF-16 units (an emoji takes 2), like the phone network does.
  const chars = unicode ? text.length : [...text].length;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return { chars, unicode, parts: chars <= single ? 1 : Math.ceil(chars / multi) };
}

const STATUS_LABEL = { queued: 'Waiting', sending: 'Sending…', sent: 'Sent', failed: 'Failed', unknown: 'Unknown', cancelled: 'Cancelled' };
const CAMPAIGN_LABEL = { running: 'Sending', paused: 'Paused', done: 'Finished', cancelled: 'Stopped' };

function ZoomCard({ zs, reload, notify }) {
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [editCreds, setEditCreds] = useState(false);
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [sender, setSender] = useState(zs.sender || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { setSender(zs.sender || ''); }, [zs.sender]);

  const run = async (fn, okMsg) => {
    setBusy(true); setErr('');
    try { await fn(); if (okMsg) notify(okMsg); await reload(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  if (!zs.configured || editCreds) {
    return (
      <div className="card zoom-card">
        <div className="zoom-head"><span className="dot off" /> <b>Step 1: add your Zoom app</b></div>
        <p className="muted small">From your <b>General app</b> in marketplace.zoom.us → App Credentials. They are stored only inside this app.
          In the Zoom app, the OAuth Redirect URL must be <code>{zs.redirect}</code></p>
        <div className="row">
          <input placeholder="Client ID" value={id} onChange={(e) => setId(e.target.value)} />
          <input placeholder="Client Secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} />
          <button className="btn primary" disabled={busy || !id || !secret}
            onClick={() => run(async () => { await api.zoomCredentials(id, secret); setEditCreds(false); setId(''); setSecret(''); }, 'Zoom app saved')}>Save</button>
          {editCreds && <button className="btn ghost" onClick={() => setEditCreds(false)}>Cancel</button>}
        </div>
        {err && <div className="error-text small">{err}</div>}
      </div>
    );
  }

  if (!zs.connected) {
    return (
      <div className="card zoom-card">
        <div className="zoom-head"><span className="dot off" /> <b>Step 2: connect your Zoom account</b></div>
        <p className="muted small">Log in with the Zoom user that owns the number you send from. You only do this once.</p>
        <div className="row">
          <button className="btn primary" disabled={busy}
            onClick={() => run(async () => { const r = await api.zoomConnect(); window.location.href = r.url; })}>Connect Zoom</button>
          <button className="btn ghost" onClick={() => setShowCode((v) => !v)}>I have a code</button>
          <button className="btn ghost small-link" onClick={() => setEditCreds(true)}>Change app ({zs.client_id})</button>
        </div>
        {showCode && (
          <div className="row">
            <input placeholder="Paste the code from the Zoom return page" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn" disabled={busy || !code.trim()} onClick={() => run(() => api.zoomCode(code), 'Zoom connected')}>Connect</button>
          </div>
        )}
        {err && <div className="error-text small">{err}</div>}
      </div>
    );
  }

  return (
    <div className="card zoom-card">
      <div className="zoom-head">
        <span className="dot on" /> <b>Zoom connected</b>{zs.user && <span className="muted"> · {zs.user}</span>}
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => run(() => api.zoomDisconnect(), 'Zoom disconnected')}>Disconnect</button>
      </div>
      <div className="row">
        <label className="small muted">Send from</label>
        {zs.numbers.length > 0 ? (
          <select value={sender} onChange={(e) => { setSender(e.target.value); run(() => api.zoomSender(e.target.value), 'Sender number saved'); }}>
            {!zs.numbers.includes(sender) && sender && <option value={sender}>{sender}</option>}
            {zs.numbers.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        ) : (
          <>
            <input className="mono" placeholder="Your Zoom Phone number" value={sender} onChange={(e) => setSender(e.target.value)} />
            <button className="btn" disabled={busy || !sender || sender === zs.sender} onClick={() => run(() => api.zoomSender(sender), 'Sender number saved')}>Save</button>
          </>
        )}
      </div>
      {err && <div className="error-text small">{err}</div>}
    </div>
  );
}

function CampaignDetail({ id, notify, onChanged }) {
  const [c, setC] = useState(null);
  const [filter, setFilter] = useState('all');
  const load = useCallback(async () => { try { setC(await api.campaign(id)); } catch { /* keep last */ } }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!c || c.status !== 'running') return undefined;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [c, load]);
  useEffect(() => { if (c && c.status !== 'running') onChanged(); }, [c?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return null;
  const act = async (fn, msg) => { try { await fn(); notify(msg); await load(); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  const done = c.sent + c.failed + c.unknown + c.cancelled;
  const pct = c.total ? Math.round((done / c.total) * 100) : 0;
  const rows = filter === 'all' ? c.rows : c.rows.filter((r) => r.status === filter);

  return (
    <div className="card campaign">
      <div className="campaign-head">
        <div>
          <div className="muted small">{new Date(c.created_at).toLocaleString()} · to “{c.list_name}” · from {c.sender}</div>
          <div className="campaign-body">{c.body}</div>
        </div>
        <span className={`pill st-${c.status}`}>{CAMPAIGN_LABEL[c.status] || c.status}</span>
      </div>
      <div className="progress"><div style={{ width: `${pct}%` }} /></div>
      <div className="stats">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}><b>{c.total}</b> total</button>
        <button className={`ok ${filter === 'sent' ? 'on' : ''}`} onClick={() => setFilter('sent')}><b>{c.sent}</b> sent</button>
        <button className={`bad ${filter === 'failed' ? 'on' : ''}`} onClick={() => setFilter('failed')}><b>{c.failed}</b> failed</button>
        {c.unknown > 0 && <button className={`warn ${filter === 'unknown' ? 'on' : ''}`} onClick={() => setFilter('unknown')}><b>{c.unknown}</b> unknown</button>}
        {c.pending > 0 && <button className={filter === 'queued' ? 'on' : ''} onClick={() => setFilter('queued')}><b>{c.pending}</b> waiting</button>}
        <span className="spacer" />
        {c.status === 'paused' && <button className="btn primary small" onClick={() => act(() => api.resumeCampaign(c.id), 'Sending resumed')}>Resume</button>}
        {['running', 'paused'].includes(c.status) && <button className="btn danger-ghost small" onClick={() => window.confirm('Stop sending? Numbers not sent yet will be skipped.') && act(() => api.cancelCampaign(c.id), 'Stopped')}>Stop</button>}
        {c.status !== 'running' && c.failed > 0 && <button className="btn small" onClick={() => act(() => api.retryCampaign(c.id), `Retrying ${c.failed} failed number(s)`)}>Retry {c.failed} failed</button>}
      </div>
      {c.error && <div className="alert warn">{c.error}</div>}
      {c.unknown > 0 && c.status !== 'running' && (
        <div className="alert warn small">
          “Unknown” means Zoom didn't answer in time, so the text may or may not have gone out. Check the Zoom app before resending.
          <button className="btn small ghost" onClick={() => window.confirm('Resend to the "unknown" numbers too? Some of them may get the text twice.') && act(() => api.retryCampaign(c.id, true), 'Retrying')}>Resend them anyway</button>
        </div>
      )}
      <div className="grid-card inner">
        <table className="grid">
          <thead><tr><th>Phone number</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.phone}</td>
                <td><span className={`pill st-${r.status}`}>{STATUS_LABEL[r.status] || r.status}</span></td>
                <td className="small muted">{r.status === 'sent' && r.sent_at ? new Date(r.sent_at).toLocaleTimeString() : (r.error || '')}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={3} className="empty muted">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function SendView({ lists, notify }) {
  const [zs, setZs] = useState(null);
  const [listId, setListId] = useState('');
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState([]);
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const loadZoom = useCallback(async () => setZs(await api.zoomStatus()), []);
  const loadHistory = useCallback(async () => {
    const h = await api.campaigns();
    setHistory(h);
    setCurrent((cur) => cur ?? (h[0] ? h[0].id : null));
  }, []);
  useEffect(() => { loadZoom(); loadHistory(); }, [loadZoom, loadHistory]);

  const list = lists.find((l) => l.id === Number(listId));
  const sms = useMemo(() => smsParts(message), [message]);
  const ready = zs?.connected && zs?.sender && list && list.contact_count > 0 && message.trim();

  const send = async () => {
    if (!window.confirm(`Send this text to ${list.contact_count} number(s) in “${list.name}” from ${zs.sender}?`)) return;
    setBusy(true); setErr('');
    try {
      const c = await api.startCampaign(list.id, message);
      setCurrent(c.id);
      setMessage('');
      notify(`Sending to ${c.total} number(s)…`);
      await loadHistory();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  if (!zs) return <div className="muted">Loading…</div>;

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Send message</h1>
          <p className="muted">Write one text and send it to every number in a saved list through your Zoom Phone number. Each number gets its own text.</p>
        </div>
      </header>

      <ZoomCard zs={zs} reload={loadZoom} notify={notify} />

      <div className={`card compose ${zs.connected ? '' : 'disabled'}`}>
        <div className="field">
          <label>List</label>
          <select value={listId} onChange={(e) => setListId(e.target.value)}>
            <option value="">{lists.length ? 'Choose a list…' : 'No lists yet. Import numbers first.'}</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.contact_count} numbers)</option>)}
          </select>
        </div>
        <div className="field">
          <label>Message</label>
          <textarea rows={5} value={message} maxLength={1600} onChange={(e) => setMessage(e.target.value)} placeholder="Type your text…" />
          <div className="muted small counter">
            {sms.chars} characters · {sms.parts} SMS part{sms.parts === 1 ? '' : 's'}{sms.unicode ? ' (contains emoji/special characters: 70 per part)' : ''}
          </div>
        </div>
        {err && <div className="alert error">{err}</div>}
        <div className="row">
          <button className="btn primary" disabled={!ready || busy} onClick={send}>
            {busy ? 'Starting…' : list ? `Send to ${list.contact_count} number(s)` : 'Send'}
          </button>
          {!zs.connected && <span className="muted small">Connect Zoom above first.</span>}
          {zs.connected && !zs.sender && <span className="muted small">Set the number to send from above.</span>}
        </div>
      </div>

      {current && <CampaignDetail key={current} id={current} notify={notify} onChanged={loadHistory} />}

      {history.length > 0 && (
        <div className="card history">
          <div className="history-title">Previous sends</div>
          {history.map((h) => (
            <button key={h.id} className={`history-row ${h.id === current ? 'on' : ''}`} onClick={() => setCurrent(h.id)}>
              <span className="muted small">{new Date(h.created_at).toLocaleString()}</span>
              <span className="ellipsis grow">{h.list_name}: {h.body}</span>
              <span className="small"><span className="ok-text">{h.sent} sent</span>{h.failed > 0 && <span className="error-text"> · {h.failed} failed</span>}</span>
              <span className={`pill st-${h.status}`}>{CAMPAIGN_LABEL[h.status] || h.status}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
