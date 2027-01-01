#!/bin/sh
set -eu

echo "[entrypoint] waiting for PostgreSQL..."
i=0
until node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.$connect().then(()=>p.$disconnect()).then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then echo "[entrypoint] database unavailable after 60s"; exit 1; fi
  sleep 2
done

echo "[entrypoint] applying Prisma schema..."
npx prisma db push --skip-generate
echo "[entrypoint] starting PumpStream v2.1..."
exec node src/index.js
