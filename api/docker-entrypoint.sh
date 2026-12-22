#!/bin/sh
set -e

case "$1" in
  api)
    echo "Applying database migrations..."
    npx prisma migrate deploy
    if [ "${SEED_DEMO_DATA:-true}" = "true" ]; then
      echo "Seeding demo data (idempotent)..."
      node dist/seed.js
    fi
    exec node dist/server.js
    ;;
  worker)
    exec node dist/worker.js
    ;;
  *)
    exec "$@"
    ;;
esac
