import { useMemo, useState } from 'react';
import { api } from './api.js';
import Dropzone from './Dropzone.jsx';

export default function ImportView({ lists, targetListId, notify, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [name, setName] = useState('');
  const [mode, setMode] = useState(targetListId ? 'existing' : 'new');
  const [existingId, setExistingId] = useState(targetListId || '');
  const [saving, setSaving] = useState(false);

  const target = lists.find((l) => l.id === Number(existingId));
  const validCount = useMemo(() => rows.filter((r) => !r.error).length, [rows]);
  const badCount = rows.length - validCount;

  const [pasted, setPasted] = useState('');

  const onFile = (f) => load(() => api.preview(f));
  const onPaste = () => load(() => api.pastePreview(pasted));

  const load = async (fetcher) => {
    setBusy(true); setError('');
    try {
      const res = await fetcher();
      setFile(res.filename);
      setRows(res.rows.map((r, i) => ({ ...r, key: i })));
      setWarnings(res.warnings || []);
      if (!name) setName(res.filename === 'Pasted numbers' ? `Pasted ${new Date().toLocaleDateString()}` : res.filename.replace(/\.(csv|xlsx)$/i, ''));
      if (!res.rows.length) setError('No contacts found.');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const edit = (key, field, value) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value, error: field === 'phone' ? null : r.error, edited: true } : r)));
  const remove = (key) => setRows((rs) => rs.filter((r) => r.key !== key));
  const removeInvalid = () => setRows((rs) => rs.filter((r) => !r.error));

  const save = async () => {
    setSaving(true); setError('');
    const contacts = rows.map((r) => ({ name: r.name, phone: r.phone }));
    try {
      let listId; let msg;
      if (mode === 'new') {
        const res = await api.createList(name.trim(), contacts);
        listId = res.list.id;
        msg = `Saved "${res.list.name}" with ${res.inserted} contact(s)`;
        if (res.skipped.length) msg += ` · ${res.skipped.length} skipped`;
      } else {
        listId = Number(existingId);
        const res = await api.addContacts(listId, contacts);
        msg = `Added ${res.inserted} contact(s) to "${target?.name}"`;
        if (res.already_in_list) msg += ` · ${res.already_in_list} already in the list`;
        if (res.skipped.length) msg += ` · ${res.skipped.length} skipped`;
      }
      notify(msg);
      onSaved(listId);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const canSave = rows.length > 0 && !saving && (mode === 'new' ? name.trim() : existingId);

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Import contacts</h1>
          <p className="muted">Upload a file, check and fix the rows, then save them as a list you can reuse.</p>
        </div>
      </header>

      {!rows.length && (
        <>
          <Dropzone onFile={onFile} busy={busy} />
          <div className="or"><span>or paste numbers</span></div>
          <div className="card paste-card">
            <textarea
              rows={6}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder={'One per line. Any of these work:\n7065550123\n+17065550123\nJohn Smith, 706-555-0123'}
            />
            <button className="btn primary" disabled={busy || !pasted.trim()} onClick={onPaste}>Check numbers</button>
          </div>
        </>
      )}
      {error && <div className="alert error">{error}</div>}

      {rows.length > 0 && (
        <>
          <div className="card save-bar">
            <div className="file-info">
              <div><b>{file}</b></div>
              <div className="muted small">
                {rows.length} row(s) · <span className="ok-text">{validCount} ready</span>
                {badCount > 0 && <> · <span className="error-text">{badCount} need fixing</span></>}
              </div>
            </div>
            <div className="save-controls">
              <div className="seg">
                <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>New list</button>
                <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')} disabled={!lists.length}>Add to existing</button>
              </div>
              {mode === 'new' ? (
                <input className="name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="List name" />
              ) : (
                <select value={existingId} onChange={(e) => setExistingId(e.target.value)}>
                  <option value="">Choose a list…</option>
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.contact_count})</option>)}
                </select>
              )}
              <button className="btn primary" disabled={!canSave} onClick={save}>
                {saving ? 'Saving…' : `Save ${badCount ? validCount : rows.length} contact(s)`}
              </button>
              <button className="btn ghost" onClick={() => { setRows([]); setFile(null); setWarnings([]); setError(''); }}>Cancel</button>
            </div>
          </div>

          {warnings.map((w) => <div key={w} className="alert warn">{w}</div>)}
          {badCount > 0 && (
            <div className="alert warn">
              {badCount} row(s) have a problem and won't be saved unless you fix them. Edited numbers are re-checked when you save.
              <button className="btn small ghost" onClick={removeInvalid}>Remove them</button>
            </div>
          )}

          <div className="card grid-card">
            <table className="grid">
              <thead><tr><th className="num">#</th><th>Name</th><th>Phone number</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key} className={r.error ? 'bad' : ''}>
                    <td className="num muted">{i + 1}</td>
                    <td><input className="cell" value={r.name} onChange={(e) => edit(r.key, 'name', e.target.value)} /></td>
                    <td><input className="cell mono" value={r.phone} onChange={(e) => edit(r.key, 'phone', e.target.value)} /></td>
                    <td>{r.error ? <span className="pill bad">{r.error}</span> : <span className="pill ok">{r.edited ? 'Edited' : 'OK'}</span>}</td>
                    <td className="actions"><button className="icon-btn" title="Remove row" onClick={() => remove(r.key)}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
