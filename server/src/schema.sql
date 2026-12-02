-- Contact lists, contacts and the message log (SQLite).
CREATE TABLE IF NOT EXISTS lists (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id     INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL,            -- stored in E.164, e.g. +14155550123
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (list_id, phone)
);
CREATE INDEX IF NOT EXISTS contacts_list_idx ON contacts(list_id);

-- One row per message per contact. Filled by the Send screen.
CREATE TABLE IF NOT EXISTS message_log (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id       INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  list_id          INTEGER REFERENCES lists(id) ON DELETE SET NULL,
  phone            TEXT NOT NULL,
  body             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued',  -- queued | sent | failed
  error            TEXT,
  zoom_message_id  TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sent_at          TEXT,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS message_log_contact_idx ON message_log(contact_id);
CREATE INDEX IF NOT EXISTS message_log_status_idx ON message_log(status);

-- Key/value app settings (Zoom tokens, sender number). Never sent to the browser.
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);

-- One row per "Send" press. message_log rows point at it.
CREATE TABLE IF NOT EXISTS campaigns (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id     INTEGER REFERENCES lists(id) ON DELETE SET NULL,
  list_name   TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL,
  sender      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running',   -- running | paused | done | cancelled
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);
