#!/bin/sh
# Brings the schema and the demo data up before serving. Every step is
# idempotent, so a restart is safe.
set -e

sh prepare-database.sh

if [ "${SEED_ON_START:-true}" = "true" ]; then
    echo "notesapp: seeding demo data…"
    node dist/seed.js
fi

# The installation is not marked here: marking takes an operator's one-time
# code, which no start script holds. `docker compose exec backend node
# dist/cli/main.js installation mark …` does it once (README).
echo "notesapp: starting…"
exec node dist/main.js
