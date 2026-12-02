-- Contact lists, contacts and the message log.
CREATE TABLE IF NOT EXISTS lists (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contacts (
  id          SERIAL PRIMARY KEY,
  list_id     INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL,            -- stored in E.164, e.g. +14155550123
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (list_id, phone)
);
CREATE INDEX IF NOT EXISTS contacts_list_idx ON contacts(list_id);

-- One row per message per contact. Filled by the Send screen (milestone 2).
CREATE TABLE IF NOT EXISTS message_log (
  id               SERIAL PRIMARY KEY,
  contact_id       INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  list_id          INTEGER REFERENCES lists(id) ON DELETE SET NULL,
  phone            TEXT NOT NULL,
  body             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued',  -- queued | sent | failed
  error            TEXT,
  zoom_message_id  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at          TIMESTAMPTZ,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_log_contact_idx ON message_log(contact_id);
CREATE INDEX IF NOT EXISTS message_log_status_idx ON message_log(status);
