-- The disputes are edited like the rest: each change adds a version, and the last one replaces the
-- others whole, as with the cities. See ADR 0014.

ALTER TABLE citation DROP CONSTRAINT citation_dispute_id_fkey;
ALTER TABLE citation RENAME COLUMN dispute_id TO dispute_version_id;
ALTER TABLE dispute_party DROP CONSTRAINT dispute_party_dispute_id_fkey;
ALTER TABLE dispute_party RENAME COLUMN dispute_id TO version_id;

ALTER TABLE dispute RENAME TO dispute_version;
ALTER TABLE dispute_version
  ADD COLUMN dispute_id uuid,
  ADD COLUMN layer bigint NOT NULL DEFAULT 0,
  ADD COLUMN current boolean NOT NULL DEFAULT true,
  -- False when it says that there was no dispute.
  ADD COLUMN holds boolean NOT NULL DEFAULT true,
  ADD COLUMN change_id uuid REFERENCES change,
  -- Its source is in the citation. Only the imported ones have the shape from one and the rest from another.
  ALTER COLUMN reference_url DROP NOT NULL,
  DROP CONSTRAINT dispute_slug_key;
UPDATE dispute_version SET dispute_id = id;
ALTER TABLE dispute_version ALTER COLUMN dispute_id SET NOT NULL;
CREATE UNIQUE INDEX dispute_version_current ON dispute_version (dispute_id) WHERE current;
CREATE UNIQUE INDEX dispute_version_slug ON dispute_version (slug) WHERE current;

ALTER TABLE citation ADD CONSTRAINT citation_dispute_version_id_fkey
  FOREIGN KEY (dispute_version_id) REFERENCES dispute_version ON DELETE CASCADE;
ALTER TABLE dispute_party ADD CONSTRAINT dispute_party_version_id_fkey
  FOREIGN KEY (version_id) REFERENCES dispute_version ON DELETE CASCADE;

-- What the map shows.
CREATE VIEW dispute AS
SELECT dispute_id AS id, id AS version_id, slug, name_es, name_en, valid, geom, reference_url
FROM dispute_version WHERE current AND holds;

-- The `entity_id` of the change is the dispute that it replaces.
CREATE TABLE change_dispute (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text NOT NULL CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  geom geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  -- False to take it from the map.
  holds boolean NOT NULL
);

CREATE TABLE change_dispute_party (
  change_id uuid NOT NULL REFERENCES change_dispute ON DELETE CASCADE,
  position smallint NOT NULL,
  role text NOT NULL CHECK (role IN ('controls', 'claims')),
  name text NOT NULL CHECK (name <> ''),
  -- Without a foreign key, like the entity of the change.
  entity_id uuid,
  -- Null for all the years of the dispute.
  valid daterange CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  PRIMARY KEY (change_id, position)
);
