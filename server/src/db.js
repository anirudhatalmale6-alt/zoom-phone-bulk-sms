// One async database API over SQLite (local installs, a single file) or Postgres (hosted, DATABASE_URL).
//   await db.get(sql, ...params)   -> first row or undefined
//   await db.all(sql, ...params)   -> rows
//   await db.run(sql, ...params)   -> { changes }
//   await db.tx(async (t) => ...)  -> runs with t.get/all/run inside one transaction
// SQL uses ? placeholders and only syntax both engines accept.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PG = !!process.env.DATABASE_URL;

let impl;
let file = null;
let NOW;

if (PG) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
  const wrap = (q) => ({
    get: async (sql, ...p) => (await q.query(toPg(sql), p)).rows[0],
    all: async (sql, ...p) => (await q.query(toPg(sql), p)).rows,
    run: async (sql, ...p) => ({ changes: (await q.query(toPg(sql), p)).rowCount }),
  });
  impl = {
    ...wrap(pool),
    exec: (sql) => pool.query(sql),
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrap(client));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
  NOW = `to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
} else {
  let Database;
  try {
    Database = require('better-sqlite3');
  } catch {
    throw new Error('The local database module is not installed. Run the start file again, or set DATABASE_URL to use Postgres.');
  }
  file = process.env.DB_FILE ? path.resolve(ROOT, process.env.DB_FILE) : path.join(ROOT, 'data', 'zsms.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sq = new Database(file);
  sq.pragma('journal_mode = WAL');
  sq.pragma('foreign_keys = ON');
  const api = {
    get: async (sql, ...p) => sq.prepare(sql).get(...p),
    all: async (sql, ...p) => sq.prepare(sql).all(...p),
    run: async (sql, ...p) => ({ changes: sq.prepare(sql).run(...p).changes }),
  };
  let depth = 0;
  impl = {
    ...api,
    exec: async (sql) => sq.exec(sql),
    // better-sqlite3 is synchronous, so awaiting its calls never yields to other requests mid-transaction.
    tx: async (fn) => {
      if (depth) return fn(api);
      depth++;
      sq.exec('BEGIN');
      try {
        const out = await fn(api);
        sq.exec('COMMIT');
        return out;
      } catch (e) {
        sq.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    sqlite: sq,
  };
  NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
}

const isUniqueViolation = (e) => e && (e.code === '23505' || e.code === 'SQLITE_CONSTRAINT_UNIQUE');

async function migrate() {
  if (PG) {
    await impl.exec(fs.readFileSync(path.join(__dirname, 'schema.pg.sql'), 'utf8'));
  } else {
    const sq = impl.sqlite;
    sq.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    // Columns added after the first local release.
    const addColumn = (table, column, ddl) => {
      const cols = sq.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!cols.includes(column)) sq.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    };
    addColumn('message_log', 'campaign_id', 'campaign_id INTEGER REFERENCES campaigns(id) ON DELETE CASCADE');
    addColumn('message_log', 'zoom_session_id', 'zoom_session_id TEXT');
    addColumn('message_log', 'attempts', 'attempts INTEGER NOT NULL DEFAULT 0');
    sq.exec('CREATE INDEX IF NOT EXISTS message_log_campaign_idx ON message_log(campaign_id)');
  }
  await loadSettings();
}

// Settings are cached in memory (single process) so reads stay synchronous.
const settings = new Map();
async function loadSettings() {
  settings.clear();
  for (const r of await impl.all('SELECT key, value FROM settings')) settings.set(r.key, r.value);
}
const getSetting = (key) => (settings.has(key) ? settings.get(key) : null);
async function setSetting(key, value) {
  if (value === null || value === undefined) {
    settings.delete(key);
    await impl.run('DELETE FROM settings WHERE key = ?', key);
  } else {
    settings.set(key, String(value));
    await impl.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, String(value));
  }
}

module.exports = {
  db: impl, migrate, NOW, file, engine: PG ? 'postgres' : 'sqlite', isUniqueViolation, getSetting, setSetting,
};
