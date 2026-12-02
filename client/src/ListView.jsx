import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

function EditableCell({ value, onSave, mono }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);

  const commit = async () => {
    if (draft === value) { setEditing(false); return; }
    setBusy(true); setErr('');
    try { await onSave(draft); setEditing(false); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  if (!editing) {
    return (
      <button className={`cell-view ${mono ? 'mono' : ''}`} onClick={() => setEditing(true)} title="Click to edit">
        {value || <span className="muted">—</span>}
      </button>
    );
  }
  return (
    <div>
      <input
        className={`cell ${mono ? 'mono' : ''} ${err ? 'invalid' : ''}`}
        autoFocus
        value={draft}
        disabled={busy}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') { setDraft(value); setErr(''); setEditing(false); }
        }}
      />
      {err && <div className="error-text small">{err}</div>}
    </div>
  );
}

export default function ListView({ listId, notify, onChanged, onDeleted, onImportMore }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addErr, setAddErr] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState('');

  const load = async () => {
    try { const l = await api.list(listId); setList(l); setTitle(l.name); } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); }, [listId]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    if (!list) return [];
    const s = q.trim().toLowerCase();
    if (!s) return list.contacts;
    const digits = s.replace(/\D/g, '');
    return list.contacts.filter((c) => c.name.toLowerCase().includes(s) || (digits && c.phone.includes(digits)));
  }, [list, q]);

  if (error) return <div className="alert error">{error}</div>;
  if (!list) return <div className="muted">Loading…</div>;

  const saveField = async (c, field, value) => {
    const updated = await api.updateContact(c.id, { [field]: value });
    setList((l) => ({ ...l, contacts: l.contacts.map((x) => (x.id === c.id ? { ...x, ...updated } : x)) }));
    notify('Saved');
    onChanged();
  };

  const removeOne = async (c) => {
    if (!window.confirm(`Delete ${c.name || c.phone}?`)) return;
    await api.deleteContact(c.id);
    setList((l) => ({ ...l, contacts: l.contacts.filter((x) => x.id !== c.id) }));
    setSelected((s) => { const n = new Set(s); n.delete(c.id); return n; });
    notify('Contact deleted');
    onChanged();
  };

  const removeSelected = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} selected contact(s)?`)) return;
    const r = await api.bulkDelete(ids);
    setList((l) => ({ ...l, contacts: l.contacts.filter((x) => !selected.has(x.id)) }));
    setSelected(new Set());
    notify(`${r.deleted} contact(s) deleted`);
    onChanged();
  };

  const addOne = async (e) => {
    e.preventDefault();
    setAddErr('');
    try {
      const r = await api.addContacts(listId, [{ name: newName, phone: newPhone }]);
      if (!r.inserted) { setAddErr('That number is already in this list'); return; }
      setNewName(''); setNewPhone('');
      await load();
      notify('Contact added');
      onChanged();
    } catch (err) { setAddErr(err.message); }
  };

  const rename = async () => {
    const t = title.trim();
    if (!t || t === list.name) { setTitle(list.name); setRenaming(false); return; }
    try { const r = await api.renameList(listId, t); setList((l) => ({ ...l, name: r.name })); setRenaming(false); onChanged(); notify('List renamed'); } catch (e) { notify(e.message, 'bad'); }
  };

  const deleteList = async () => {
    if (!window.confirm(`Delete the list "${list.name}" and all ${list.contacts.length} contact(s) in it? This cannot be undone.`)) return;
    await api.deleteList(listId);
    notify('List deleted');
    onDeleted();
  };

  const allShownSelected = shown.length > 0 && shown.every((c) => selected.has(c.id));
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    if (allShownSelected) shown.forEach((c) => n.delete(c.id)); else shown.forEach((c) => n.add(c.id));
    return n;
  });

  return (
    <div>
      <header className="page-head">
        <div>
          {renaming ? (
            <input className="title-input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename}
              onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') { setTitle(list.name); setRenaming(false); } }} />
          ) : (
            <h1 className="editable-title" onClick={() => setRenaming(true)} title="Click to rename">{list.name}</h1>
          )}
          <p className="muted">{list.contacts.length} contact(s) · click any name or number to edit it</p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={onImportMore}>Import more</button>
          <button className="btn danger-ghost" onClick={deleteList}>Delete list</button>
        </div>
      </header>

      <form className="card add-row" onSubmit={addOne}>
        <input placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <input placeholder="Phone number" className="mono" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
        <button className="btn primary" disabled={!newPhone.trim()}>Add contact</button>
        {addErr && <span className="error-text small">{addErr}</span>}
      </form>

      <div className="toolbar">
        <input className="search" placeholder="Search name or number…" value={q} onChange={(e) => setQ(e.target.value)} />
        {selected.size > 0 && (
          <button className="btn danger-ghost" onClick={removeSelected}>Delete {selected.size} selected</button>
        )}
      </div>

      <div className="card grid-card">
        <table className="grid">
          <thead>
            <tr>
              <th className="chk"><input type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Select all" /></th>
              <th>Name</th><th>Phone number</th><th>Added</th><th />
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.id} className={selected.has(c.id) ? 'sel' : ''}>
                <td className="chk">
                  <input type="checkbox" checked={selected.has(c.id)} aria-label="Select row"
                    onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                </td>
                <td><EditableCell value={c.name} onSave={(v) => saveField(c, 'name', v)} /></td>
                <td><EditableCell value={c.phone} mono onSave={(v) => saveField(c, 'phone', v)} /></td>
                <td className="muted small">{new Date(c.created_at).toLocaleDateString()}</td>
                <td className="actions"><button className="icon-btn" title="Delete contact" onClick={() => removeOne(c)}>🗑</button></td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={5} className="empty muted">{q ? 'No contacts match your search.' : 'This list is empty.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
