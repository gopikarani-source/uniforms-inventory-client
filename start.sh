#!/usr/bin/env bash
# Local mode: data in ./data, local sign-in, mails wait in the Outbox
cd "$(dirname "$0")"
# v4.4.2: a source zip unzipped inside the app folder has no data: start the real app in the folder above instead
if [ ! -f data/db.json ] && [ -f ../data/db.json ] && [ -f ../start.sh ]; then
  echo "This folder is a copy of the app's source files, not the app itself. Starting the app in the folder above."
  exec bash ../start.sh
fi
command -v node >/dev/null || { echo "Please install Node.js LTS from https://nodejs.org"; exit 1; }
export STORAGE=file AUTH_MODE=local MAIL_PROVIDER=outbox PORT="${PORT:-3000}"
node scripts/prestart.mjs; ready=$?
if [ "$ready" = "2" ]; then npm install --no-fund --no-audit || exit 1; ready=3; fi
if [ "$ready" = "3" ]; then npm run build || exit 1; fi
PORT=$(node scripts/port-check.mjs "$PORT"); state=$?
if [ "$state" = "10" ]; then echo "Uniforms Inventory is already running at http://localhost:$PORT"; node scripts/open-when-ready.mjs "$PORT"; exit 0; fi
if [ "$state" = "1" ]; then echo "Ports $PORT to $((PORT+10)) are all in use by other programs."; exit 1; fi
export PORT
echo "Uniforms Inventory is starting at http://localhost:$PORT (the browser opens when it is ready)"
node scripts/open-when-ready.mjs "$PORT" &
node server/index.js
