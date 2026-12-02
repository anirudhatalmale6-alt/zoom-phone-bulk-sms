// First-run helper: creates the .env file next to the start scripts.
// Asks for a login password and (optionally) the Zoom credentials, so secrets never leave this computer.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');

const envPath = path.join(__dirname, '..', '..', '.env');
if (fs.existsSync(envPath)) process.exit(0);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q) => {
  process.stdout.write(q);
  const { value, done } = await lines.next();
  if (done) { console.error('\nSetup cancelled.'); process.exit(1); }
  return value.trim();
};

(async () => {
  console.log('\nFirst-time setup (you only do this once).\n');
  let password = '';
  while (password.length < 6) {
    password = await ask('Choose a password for the app login (6+ characters): ');
    if (password.length < 6) console.log('  Too short, please try again.');
  }
  console.log('\nZoom details. You can press Enter to skip these now and add them to the .env file later.');
  const accountId = await ask('  Zoom Account ID: ');
  const clientId = await ask('  Zoom Client ID: ');
  const clientSecret = await ask('  Zoom Client Secret: ');
  const sender = await ask('  Zoom Phone number to send from (e.g. +14155550123): ');
  rl.close();

  const env = [
    'PORT=4000',
    'HOST=127.0.0.1',
    `APP_PASSWORD=${password}`,
    `SESSION_SECRET=${crypto.randomBytes(32).toString('hex')}`,
    'COOKIE_SECURE=false',
    'DEFAULT_COUNTRY=US',
    '',
    `ZOOM_ACCOUNT_ID=${accountId}`,
    `ZOOM_CLIENT_ID=${clientId}`,
    `ZOOM_CLIENT_SECRET=${clientSecret}`,
    `ZOOM_SENDER_NUMBER=${sender}`,
    '',
  ].join('\n');
  fs.writeFileSync(envPath, env, { mode: 0o600 });
  console.log(`\nSaved settings to ${envPath}\n`);
})();
