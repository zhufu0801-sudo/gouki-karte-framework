#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js 22.16 以上が必要です: https://nodejs.org/"; exit 1; }
exec node --disable-warning=ExperimentalWarning server.js --open "$@"
