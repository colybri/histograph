#!/bin/bash
# Used by `make test`. Rehearses a restore with sample data in a database of its own.
set -euo pipefail

export PGDATABASE=backup_check
drop() { dropdb --maintenance-db=postgres --if-exists --force "$PGDATABASE"; }
trap 'drop; rclone purge "storage:$BACKUP_BUCKET/$PGDATABASE"' EXIT

drop
createdb --maintenance-db=postgres "$PGDATABASE"
psql --quiet --set=ON_ERROR_STOP=1 <<'SQL'
CREATE EXTENSION postgis;
CREATE EXTENSION btree_gist;
CREATE TABLE territory (
  entity_id int NOT NULL,
  name text NOT NULL,
  valid daterange NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL,
  EXCLUDE USING gist (entity_id WITH =, valid WITH &&)
);
INSERT INTO territory VALUES
  (1, 'Súmer', '[4000-01-01 BC,0027-01-01 BC)', ST_Multi(ST_MakeEnvelope(44, 30, 47, 33, 4326))),
  (1, 'Ρώμη', '[0027-01-01 BC,0117-01-01)', ST_Multi(ST_MakeEnvelope(-9, 30, 40, 50, 4326)));
SQL
rehearse.sh
