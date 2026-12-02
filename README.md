# Zoom Phone Bulk SMS – Web App

React front end + Node.js/Express API + PostgreSQL.
Your Zoom credentials stay on the server in `.env`. The browser never sees them.

## Features (milestone 1 – contact management)
- Drag-and-drop CSV / Excel (.xlsx) import. It reads the `Name` and `Phone Number` columns and recognises common header variants
- Preview grid before saving: invalid or duplicate numbers are highlighted and can be fixed inline or removed
- Phone numbers are converted to E.164 (`+14155550123`), the format Zoom expects (`DEFAULT_COUNTRY` is used for numbers without a country code)
- Saved lists: create a new list or add to an existing one (duplicates are skipped automatically)
- Contact grid: click to edit name/number, delete one row or several selected rows, search, add a single contact, rename or delete a list
- Team login (shared password from `.env`, httpOnly signed cookie, rate-limited)

Next milestone: the Send screen (Zoom Phone SMS API) writes every result to `message_log`.

## Database
Tables are created automatically on startup (`server/src/schema.sql`):
- `lists` (id, name, timestamps)
- `contacts` (id, list_id, name, phone, timestamps), unique per list + phone
- `message_log` (id, contact_id, list_id, phone, body, status, error, zoom_message_id, created_at, sent_at, updated_at)

## Setup
Requirements: Node.js 20+, PostgreSQL 13+.

```bash
# 1. database
sudo -u postgres psql -c "CREATE USER zsms WITH PASSWORD 'choose-a-password';"
sudo -u postgres psql -c "CREATE DATABASE zsms OWNER zsms;"

# 2. config
cp .env.example .env        # then fill in the values
openssl rand -hex 32        # paste as SESSION_SECRET

# 3. install + build
cd server && npm ci && cd ..
cd client && npm ci && npm run build && cd ..

# 4. run
cd server && npm start      # serves the API and the built UI on PORT (default 4000)
```

To run it in production, keep it running with pm2 or systemd and put Nginx (with HTTPS) in front of it,
then set `COOKIE_SECURE=true`.

Development: run `npm start` in `server/` and `npm run dev` in `client/` (Vite proxies `/api` to port 4000).

## API (all under `/api`, login required)
| Method | Path | Purpose |
|---|---|---|
| POST | `/import/preview` | multipart `file` (.csv/.xlsx) → parsed + validated rows (nothing saved) |
| GET | `/lists` | lists with contact counts |
| POST | `/lists` | `{name, contacts:[{name,phone}]}` create list |
| GET/PATCH/DELETE | `/lists/:id` | get with contacts / rename / delete |
| POST | `/lists/:id/contacts` | add contacts to a list |
| PATCH/DELETE | `/contacts/:id` | edit / delete a contact |
| POST | `/contacts/bulk-delete` | `{ids:[...]}` |
