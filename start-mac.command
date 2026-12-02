#!/bin/bash
# Double-click to start Zoom SMS on a Mac.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Please install the LTS version from https://nodejs.org and run this file again."
  read -r -p "Press Enter to close..."
  exit 1
fi

fail() { echo; echo "Something went wrong. Please send a screenshot of this window."; read -r -p "Press Enter to close..."; exit 1; }

if [ ! -d server/node_modules ]; then
  echo "Installing, please wait. This only happens the first time..."
  npm --prefix server install --omit=dev || fail
fi
if [ ! -f client/dist/index.html ]; then
  echo "Building the app, please wait. This only happens the first time..."
  npm --prefix client install && npm --prefix client run build || fail
fi
if [ ! -f .env ]; then
  node server/scripts/setup-env.js || fail
fi

node server/src/index.js --open
