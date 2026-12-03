#!/bin/bash
# Double-click to start Zoom SMS on a Mac.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Please install the LTS version from https://nodejs.org and run this file again."
  read -r -p "Press Enter to close..."
  exit 1
fi

fail() { echo; echo "Something went wrong. Please send a screenshot of this window."; read -r -p "Press Enter to close..."; exit 1; }

# Install / rebuild on first run and whenever VERSION changes (after an update).
if [ ! -f client/dist/index.html ] || ! cmp -s VERSION client/dist/VERSION; then
  echo "Installing / updating. This takes 2-3 minutes - please do not press any keys."
  npm --prefix server install --omit=dev --no-audit --no-fund --loglevel=error || fail
  npm --prefix client install --no-audit --no-fund --loglevel=error && npm --prefix client run build || fail
  cp VERSION client/dist/VERSION
fi
if [ ! -f .env ]; then
  node server/scripts/setup-env.js || fail
fi

node server/src/index.js --open
