#!/bin/bash
# Database per service (CDC section 6): one Postgres container, one database per service.
set -euo pipefail

create_db() {
  local db=$1
  echo "Creating database $db"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -c "CREATE DATABASE $db;"
}

for db in donor_db inventory_db request_db matching_db reward_db keycloak_db; do
  create_db "$db"
done

# PostGIS for geospatial services
for db in donor_db matching_db; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" -c "CREATE EXTENSION IF NOT EXISTS postgis;"
done
