#!/usr/bin/env bash
# One-command start:  ./start.sh          (HTTPS on 8443 - phone cameras need HTTPS)
#                     HTTP=1 ./start.sh   (plain http on 8000, fine on this laptop via localhost)
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-audit --no-fund
[ -f dist/index.html ] || npm run build
node --no-warnings -e "import('./server/core.js').then(c=>{c.loadConfig();c.db()})"     # creates config.json + secret on first run
exec node --no-warnings server/index.js
