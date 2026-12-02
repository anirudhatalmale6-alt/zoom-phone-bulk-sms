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

function migrate() {
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
}
// Create tables before any route prepares its statements.
migrate();

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

module.exports = { db, migrate, NOW, file };
