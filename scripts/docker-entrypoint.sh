#!/bin/sh
set -e

echo "[entrypoint] waiting for database..."
# Simple retry loop for Postgres readiness
i=0
until node -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.\$connect().then(() => p.\$disconnect()).then(() => process.exit(0)).catch(() => process.exit(1));
" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 30 ]; then
    echo "[entrypoint] database not reachable after 30s"
    exit 1
  fi
  sleep 1
done

echo "[entrypoint] applying schema (prisma db push)..."
npx prisma db push --skip-generate --accept-data-loss

echo "[entrypoint] starting PumpStream..."
exec node src/index.js
