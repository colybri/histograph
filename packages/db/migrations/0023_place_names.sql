-- Names on the map that are not an entity: of a place (toponym) or of a people (ethnonym). Each one
-- is a point and some years, without borders. They are edited like the disputes: each change adds a
-- version, and the last one replaces the others whole.
CREATE TABLE place_name_version (
  id uuid PRIMARY KEY,
  place_name_id uuid NOT NULL,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('toponym', 'ethnonym')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- Approximate.
  location geometry(Point, 4326) NOT NULL,
  -- The state that used the name.
  used_by_id uuid NOT NULL REFERENCES entity,
  -- The city or the region that it refers to, if it is known.
  refers_to_id uuid REFERENCES entity,
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that the name was never there.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX place_name_version_current ON place_name_version (place_name_id) WHERE current;
CREATE UNIQUE INDEX place_name_version_slug ON place_name_version (slug) WHERE current;

ALTER TABLE citation
  ADD COLUMN place_name_version_id uuid REFERENCES place_name_version ON DELETE CASCADE,
  DROP CONSTRAINT citation_check,
  ADD CONSTRAINT citation_check CHECK (num_nonnulls(
    territory_version_id, entity_relation_id, city_version_id, dispute_version_id,
    place_name_version_id
  ) = 1);
CREATE INDEX citation_place_name ON citation (place_name_version_id);

-- What the map shows. The states that were merged give way to the one that took them.
CREATE VIEW place_name AS
SELECT place_name_id AS id, id AS version_id, slug, kind, name_es, name_en, valid, location,
  current_entity(used_by_id) AS used_by_id, current_entity(refers_to_id) AS refers_to_id
FROM place_name_version WHERE current AND holds;

-- The `entity_id` of the change is the name that it replaces.
CREATE TABLE change_place_name (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('toponym', 'ethnonym')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  location geometry(Point, 4326) NOT NULL,
  -- Without a foreign key, like the entity of the change.
  used_by_id uuid NOT NULL,
  refers_to_id uuid,
  -- False to take it from the map.
  holds boolean NOT NULL
);
