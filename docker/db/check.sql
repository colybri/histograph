-- Used by `make test`. Everything runs in a transaction that is rolled back.
BEGIN;
SELECT 'ok: PostgreSQL ' || current_setting('server_version') || ', PostGIS ' || postgis_lib_version();

CREATE TEMP TABLE territory_version (
  entity_id int NOT NULL,
  hypothesis text NOT NULL,
  valid daterange NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom)),
  status text NOT NULL,
  EXCLUDE USING gist (entity_id WITH =, hypothesis WITH =, valid WITH &&) WHERE (status = 'published')
);
INSERT INTO territory_version VALUES
  (1, 'main', '[4000-01-01 BC,0027-01-01 BC)', ST_Multi(ST_MakeEnvelope(0, 0, 1, 1, 4326)), 'published'),
  (1, 'main', '[0027-01-01 BC,0117-01-01)', ST_Multi(ST_MakeEnvelope(0, 0, 2, 2, 4326)), 'published'),
  (1, 'main', '[0100-01-01 BC,0050-01-01)', ST_Multi(ST_MakeEnvelope(0, 0, 2, 2, 4326)), 'draft'),
  (1, 'alternative', '[0100-01-01 BC,0050-01-01)', ST_Multi(ST_MakeEnvelope(0, 0, 2, 2, 4326)), 'published');
DO $$
BEGIN
  INSERT INTO territory_version VALUES
    (1, 'main', '[0100-01-01 BC,0050-01-01)', ST_Multi(ST_MakeEnvelope(0, 0, 1, 1, 4326)), 'published');
  RAISE EXCEPTION 'an overlapping territory was accepted';
EXCEPTION WHEN exclusion_violation THEN
  NULL;
END $$;
SELECT 'ok: dates from 4000 BC and overlap constraint';
ROLLBACK;
