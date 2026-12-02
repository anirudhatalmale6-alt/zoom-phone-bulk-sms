import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Login from './Login.jsx';
import ImportView from './ImportView.jsx';
import ListView from './ListView.jsx';
import SendView from './SendView.jsx';
import Toast from './Toast.jsx';

export default function App() {
  const [auth, setAuth] = useState(null); // null = checking
  const [lists, setLists] = useState([]);
  const [view, setView] = useState({ type: 'import' });
  const [toast, setToast] = useState(null);
  const [sendKey, setSendKey] = useState(0);

  const notify = useCallback((msg, kind = 'ok') => setToast({ msg, kind, at: Date.now() }), []);

  const refreshLists = useCallback(async () => {
    try { setLists(await api.lists()); } catch (e) { if (e.status === 401) setAuth(false); }
  }, []);

  useEffect(() => { api.me().then((r) => setAuth(r.loggedIn)).catch(() => setAuth(false)); }, []);

  // Coming back from Zoom login: /?zoom=connected or /?zoom=error&msg=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const z = q.get('zoom');
    if (!z) return;
    setView({ type: 'send' });
    setSendKey((k) => k + 1);
    if (z === 'connected') notify('Zoom connected');
    else notify(q.get('msg') || 'Zoom connection failed', 'bad');
    window.history.replaceState(null, '', '/');
  }, [notify]);
  useEffect(() => { if (auth) refreshLists(); }, [auth, refreshLists]);

  if (auth === null) return <div className="center muted">Loading…</div>;
  if (!auth) return <Login onLogin={() => setAuth(true)} />;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-dot" />
          Zoom SMS
        </div>
        <nav>
          <button className={`nav-item ${view.type === 'import' ? 'active' : ''}`} onClick={() => setView({ type: 'import' })}>
            <span className="nav-icon">＋</span> Import numbers
          </button>
          <button className={`nav-item ${view.type === 'send' ? 'active' : ''}`} onClick={() => { setView({ type: 'send' }); setSendKey((k) => k + 1); }}>
            <span className="nav-icon">✉</span> Send message
          </button>
        </nav>
        <div className="sidebar-section">Saved lists</div>
        <div className="list-nav">
          {lists.length === 0 && <div className="muted small pad">No lists yet</div>}
          {lists.map((l) => (
            <button
              key={l.id}
              className={`nav-item list-item ${view.type === 'list' && view.id === l.id ? 'active' : ''}`}
              onClick={() => setView({ type: 'list', id: l.id })}
            >
              <span className="ellipsis">{l.name}</span>
              <span className="count">{l.contact_count}</span>
            </button>
          ))}
        </div>
        <button className="nav-item logout" onClick={async () => { await api.logout(); setAuth(false); }}>Log out</button>
      </aside>

      <main className="main">
        {view.type === 'import' && (
          <ImportView
            key={`import-${view.targetListId || 'new'}`}
            lists={lists}
            targetListId={view.targetListId}
            notify={notify}
            onSaved={async (listId) => { await refreshLists(); setView({ type: 'list', id: listId }); }}
          />
        )}
        {view.type === 'list' && (
          <ListView
            key={`list-${view.id}`}
            listId={view.id}
            notify={notify}
            onChanged={refreshLists}
            onDeleted={async () => { await refreshLists(); setView({ type: 'import' }); }}
            onImportMore={() => setView({ type: 'import', targetListId: view.id })}
          />
        )}
        {view.type === 'send' && <SendView key={sendKey} lists={lists} notify={notify} />}
      </main>
      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}
