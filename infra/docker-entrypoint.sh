#!/bin/sh
# Applies database migrations (if the service uses Prisma), then starts the service.
set -e
cd "/app/services/$SERVICE"
if [ -d prisma/migrations ]; then
  echo "Applying migrations for $SERVICE"
  node /app/node_modules/prisma/build/index.js migrate deploy
fi
exec node dist/server.js
