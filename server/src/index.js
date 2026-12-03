require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
// Optional second file with just the Zoom app credentials (lets an update add them without touching .env).
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', 'zoom-credentials.env'), quiet: true });
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { migrate, engine, file } = require('./db');
const { parseContactsFile } = require('./lib/parseFile');
const auth = require('./lib/auth');
const { router: listsRouter } = require('./routes/lists');
const contactsRouter = require('./routes/contacts');
const campaignsRouter = require('./routes/campaigns');
const { router: zoomRouter, oauthCallback } = require('./routes/zoom');
const sender = require('./lib/sender');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// --- auth ---
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 });
app.post('/api/login', loginLimiter, (req, res) => {
  if (!auth.passwordMatches(req.body?.password)) return res.status(401).json({ error: 'Wrong password' });
  auth.setSession(res);
  res.json({ ok: true });
});
app.post('/api/logout', (_req, res) => { auth.clearSession(res); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ loggedIn: auth.isLoggedIn(req) }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Zoom sends the browser back here (via the HTTPS return page). Protected by the one-time state value.
app.get('/oauth/callback', oauthCallback);

app.use('/api', auth.requireAuth);

// --- import preview: parse CSV/XLSX, return rows for the grid (nothing saved yet) ---
app.post('/api/import/preview', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const result = await parseContactsFile(req.file.buffer, req.file.originalname);
    res.json({ filename: req.file.originalname, ...result });
  } catch (e) { next(e); }
});

// --- paste preview: numbers (and optional names) typed or pasted into a box ---
app.post('/api/import/paste', async (req, res) => {
  const text = String(req.body?.text ?? '');
  if (!text.trim()) return res.status(400).json({ error: 'Nothing pasted' });
  // Accept "Name, number", "Name<TAB>number" (copied from Excel) or just one number per line.
  const csv = text.split(/\r?\n/).map((l) => l.replace(/\t/g, ',')).join('\n');
  const result = await parseContactsFile(Buffer.from(csv, 'utf8'), 'pasted.csv');
  res.json({ filename: 'Pasted numbers', rows: result.rows, warnings: [] });
});

app.use('/api/lists', listsRouter);
app.use('/api/contacts', contactsRouter);
app.use('/api/campaigns', campaignsRouter);
app.use('/api/zoom', zoomRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// --- serve the built React app ---
const dist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false }));
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File is too large (max 10 MB)' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.message });
});

const PORT = Number(process.env.PORT || 4000);
if (!process.env.APP_PASSWORD) {
  console.error('APP_PASSWORD is missing from the .env file. Delete .env and run the start file again to set it up.');
  process.exit(1);
}

(async () => {
  await migrate();
  await sender.start();
  app.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    const where = engine === 'postgres' ? 'Postgres (DATABASE_URL)' : file;
    console.log(`\n  Zoom SMS is running:  http://localhost:${PORT}\n  Database: ${where}\n  Keep this window open while you use the app.\n`);
    if (process.argv.includes('--open')) openBrowser(`http://localhost:${PORT}`);
  });
})().catch((e) => {
  console.error('Startup failed:', e.message);
  process.exit(1);
});

function openBrowser(url) {
  const { spawn } = require('child_process');
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try { const p = spawn(cmd, args, { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch { /* user can open the address manually */ }
}
