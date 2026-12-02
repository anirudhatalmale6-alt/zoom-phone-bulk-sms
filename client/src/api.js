async function request(method, url, body, isForm = false) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    if (isForm) opts.body = body;
    else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  }
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  me: () => request('GET', '/api/me'),
  login: (password) => request('POST', '/api/login', { password }),
  logout: () => request('POST', '/api/logout'),
  preview: (file) => { const f = new FormData(); f.append('file', file); return request('POST', '/api/import/preview', f, true); },
  pastePreview: (text) => request('POST', '/api/import/paste', { text }),
  lists: () => request('GET', '/api/lists'),
  list: (id) => request('GET', `/api/lists/${id}`),
  createList: (name, contacts) => request('POST', '/api/lists', { name, contacts }),
  renameList: (id, name) => request('PATCH', `/api/lists/${id}`, { name }),
  deleteList: (id) => request('DELETE', `/api/lists/${id}`),
  addContacts: (id, contacts) => request('POST', `/api/lists/${id}/contacts`, { contacts }),
  updateContact: (id, patch) => request('PATCH', `/api/contacts/${id}`, patch),
  deleteContact: (id) => request('DELETE', `/api/contacts/${id}`),
  bulkDelete: (ids) => request('POST', '/api/contacts/bulk-delete', { ids }),
};
