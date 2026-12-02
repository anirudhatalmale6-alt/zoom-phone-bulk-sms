# Zoom Phone Bulk SMS – Web App

React front end + Node.js/Express API + SQLite (a single database file, nothing extra to install).
It runs on your own computer, so no hosting is needed. Your Zoom credentials stay in the local `.env` file and the browser never sees them.

## Quick start (Windows or Mac)
1. Install **Node.js LTS** from https://nodejs.org (one time).
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Double-click **`start-windows.bat`** (Windows) or **`start-mac.command`** (Mac).
   - The first run installs everything (about 1 minute) and asks you to pick a login password and, optionally, your Zoom details.
   - Your browser then opens at http://localhost:4000.
4. Keep the black window open while you use the app. Close it to stop the app.

On a Mac, if you see "cannot be opened because it is from an unidentified developer", right-click `start-mac.command` → **Open** → **Open**.

Your data is saved in `data/zsms.db`. Copy that file to back it up. Settings are in `.env`; edit it with any text editor and restart the app.

## Features (milestone 1 – number lists)
Numbers only: there is no Name column in the app (the `name` field stays empty in the database).
- Drag-and-drop CSV / Excel (.xlsx) import, or paste numbers straight into a box (one per line, with or without names). A file can be a single column of numbers with no header, or have a `Phone Number` column
- Preview grid before saving: invalid or duplicate numbers are highlighted and can be fixed inline or removed
- Phone numbers are converted to E.164 (`+14155550123`), the format Zoom expects (`DEFAULT_COUNTRY` is used for numbers without a country code)
- Saved lists: create a new list or add to an existing one (duplicates are skipped automatically)
- Number grid: click to edit a number, delete one or several selected numbers, search, add a single number, rename or delete a list
- Team login (shared password from `.env`, httpOnly signed cookie, rate-limited)

Next milestone: the Send screen (Zoom Phone SMS API) writes every result to `message_log`.

## Database
Tables are created automatically on startup (`server/src/schema.sql`):
SQLite file `data/zsms.db`.
- `lists` (id, name, timestamps)
- `contacts` (id, list_id, name, phone, timestamps), unique per list + phone
- `message_log` (id, contact_id, list_id, phone, body, status, error, zoom_message_id, created_at, sent_at, updated_at)

## Manual setup (developers)
```bash
cp .env.example .env             # fill in APP_PASSWORD + SESSION_SECRET (openssl rand -hex 32)
cd server && npm install && cd ..
cd client && npm install && npm run build && cd ..
node server/src/index.js         # serves the API + UI on PORT (default 4000)
```
Development: run the server and `npm run dev` in `client/` (Vite proxies `/api` to port 4000).

## API (all under `/api`, login required)
| Method | Path | Purpose |
|---|---|---|
| POST | `/import/preview` | multipart `file` (.csv/.xlsx) → parsed + validated rows (nothing saved) |
| POST | `/import/paste` | `{text}` pasted numbers → parsed + validated rows (nothing saved) |
| GET | `/lists` | lists with contact counts |
| POST | `/lists` | `{name, contacts:[{name,phone}]}` create list |
| GET/PATCH/DELETE | `/lists/:id` | get with contacts / rename / delete |
| POST | `/lists/:id/contacts` | add contacts to a list |
| PATCH/DELETE | `/contacts/:id` | edit / delete a contact |
| POST | `/contacts/bulk-delete` | `{ids:[...]}` |
