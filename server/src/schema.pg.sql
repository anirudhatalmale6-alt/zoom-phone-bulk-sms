-- Postgres schema (hosted installs, DATABASE_URL). Timestamps are ISO text, same as the SQLite version.
CREATE TABLE IF NOT EXISTS lists (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
CREATE TABLE IF NOT EXISTS contacts (
  id          SERIAL PRIMARY KEY,
  list_id     INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE (list_id, phone)
);
CREATE INDEX IF NOT EXISTS contacts_list_idx ON contacts(list_id);
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);
CREATE TABLE IF NOT EXISTS campaigns (
  id          SERIAL PRIMARY KEY,
  list_id     INTEGER REFERENCES lists(id) ON DELETE SET NULL,
  list_name   TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL,
  sender      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running',
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS message_log (
  id               SERIAL PRIMARY KEY,
  campaign_id      INTEGER REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id       INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  list_id          INTEGER REFERENCES lists(id) ON DELETE SET NULL,
  phone            TEXT NOT NULL,
  body             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued',
  error            TEXT,
  zoom_message_id  TEXT,
  zoom_session_id  TEXT,
  attempts         INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  sent_at          TEXT,
  updated_at       TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
CREATE INDEX IF NOT EXISTS message_log_campaign_idx ON message_log(campaign_id);
CREATE INDEX IF NOT EXISTS message_log_status_idx ON message_log(status);
