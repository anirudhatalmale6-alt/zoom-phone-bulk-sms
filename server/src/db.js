// SQLite database stored in a single file (default: <app folder>/data/zsms.db).
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..', '..');
const file = process.env.DB_FILE
  ? path.resolve(ROOT, process.env.DB_FILE)
  : path.join(ROOT, 'data', 'zsms.db');
fs.mkdirSync(path.dirname(file), { recursive: true });

const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function addColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

function migrate() {
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Columns added after the first release (older databases get them here).
  addColumn('message_log', 'campaign_id', 'campaign_id INTEGER REFERENCES campaigns(id) ON DELETE CASCADE');
  addColumn('message_log', 'zoom_session_id', 'zoom_session_id TEXT');
  addColumn('message_log', 'attempts', 'attempts INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS message_log_campaign_idx ON message_log(campaign_id)');
}
// Create tables before any route prepares its statements.
migrate();

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const getSetting = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
const setSetting = (key, value) => {
  if (value === null || value === undefined) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  else db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
};

module.exports = { db, migrate, NOW, file, getSetting, setSetting };
