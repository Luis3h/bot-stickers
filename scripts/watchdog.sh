#!/usr/bin/env bash
# Envoltorio del watchdog portable para Linux/Termux.
# Uso: bash scripts/watchdog.sh [--command "npm start"] [--stale-ms 120000] ...
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$DIR/watchdog.mjs" "$@"
