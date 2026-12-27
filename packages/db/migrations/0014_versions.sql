-- The database is the source of truth from now on: the sources are imported once, to fill it, and
-- each change adds a version on top of the others, without deleting them. See ADR 0014.

-- First, everything goes back to how the import left it. The worker applies the changes again.
DELETE FROM entity_relation WHERE change_id IS NOT NULL;
DELETE FROM territory_version WHERE change_id IS NOT NULL;
DELETE FROM entity WHERE change_id IS NOT NULL;
UPDATE territory_version SET hypothesis = 'main' WHERE hypothesis = 'replaced';
INSERT INTO entity_relation (id, subject_id, object_id, type, valid, attributes, import_batch_id)
  SELECT id, subject_id, object_id, type, valid, attributes, import_batch_id FROM replaced_relation;
INSERT INTO citation (source_id, entity_relation_id, locator)
  SELECT (c ->> 'source_id')::uuid, id, c ->> 'locator'
  FROM replaced_relation, jsonb_array_elements(citations) AS c;
DELETE FROM citation WHERE city_id IN (SELECT entity_id FROM replaced_city);
UPDATE city SET location = r.location, valid = r.valid, since = r.since
  FROM replaced_city r WHERE city.entity_id = r.entity_id;
INSERT INTO citation (source_id, city_id, locator)
  SELECT (c ->> 'source_id')::uuid, entity_id, c ->> 'locator'
  FROM replaced_city, jsonb_array_elements(citations) AS c;
DROP TABLE replaced_relation, replaced_city;
DELETE FROM source WHERE change_id IS NOT NULL;
UPDATE change SET applied_at = NULL, problem = NULL;

-- The changes take the next layer. What was imported is in layer 0, under all of them.
CREATE SEQUENCE change_layer;

-- `valid` is what the version says, and never changes. `shown` is what the map takes from it: the
-- years that no later version covers. The worker keeps it up to date.
CREATE FUNCTION show_whole_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.shown := coalesce(NEW.shown, datemultirange(NEW.valid));
  RETURN NEW;
END $$;

ALTER TABLE territory_version
  ADD COLUMN layer bigint NOT NULL DEFAULT 0,
  ADD COLUMN shown datemultirange;
UPDATE territory_version SET shown = datemultirange(valid);
ALTER TABLE territory_version
  ALTER COLUMN shown SET NOT NULL,
  DROP CONSTRAINT territory_no_overlap,
  -- Deferrable, so that two versions can swap their years in one statement.
  ADD CONSTRAINT territory_no_overlap EXCLUDE USING gist (
    entity_id WITH =,
    hypothesis WITH =,
    shown WITH &&
  ) WHERE (status = 'published') DEFERRABLE;
CREATE TRIGGER show_whole_version BEFORE INSERT ON territory_version
  FOR EACH ROW EXECUTE FUNCTION show_whole_version();

ALTER TABLE entity_relation
  ADD COLUMN layer bigint NOT NULL DEFAULT 0,
  ADD COLUMN shown datemultirange,
  -- False when it says that the relation did not exist in those years.
  ADD COLUMN holds boolean NOT NULL DEFAULT true;
UPDATE entity_relation SET shown = datemultirange(valid);
ALTER TABLE entity_relation
  ALTER COLUMN shown SET NOT NULL,
  DROP CONSTRAINT entity_relation_subject_id_object_id_type_valid_excl,
  ADD CONSTRAINT relation_no_overlap EXCLUDE USING gist (
    subject_id WITH =,
    object_id WITH =,
    type WITH =,
    shown WITH &&
  ) DEFERRABLE;
CREATE TRIGGER show_whole_version BEFORE INSERT ON entity_relation
  FOR EACH ROW EXECUTE FUNCTION show_whole_version();

-- A city has one place and one life at a time, so its last version replaces the others whole.
ALTER TABLE citation DROP CONSTRAINT citation_city_id_fkey;
ALTER TABLE citation RENAME COLUMN city_id TO city_version_id;
ALTER TABLE city RENAME TO city_version;
ALTER TABLE city_version
  ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN layer bigint NOT NULL DEFAULT 0,
  ADD COLUMN current boolean NOT NULL DEFAULT true,
  ADD COLUMN change_id uuid REFERENCES change;
UPDATE city_version SET id = entity_id;
ALTER TABLE city_version DROP CONSTRAINT city_pkey, ADD PRIMARY KEY (id);
ALTER TABLE citation ADD CONSTRAINT citation_city_version_id_fkey
  FOREIGN KEY (city_version_id) REFERENCES city_version ON DELETE CASCADE;
CREATE UNIQUE INDEX city_version_current ON city_version (entity_id) WHERE current;
CREATE INDEX city_version_entity ON city_version (entity_id);

-- What the map shows. Everything that reads the map uses these views, and not the tables.
CREATE VIEW city AS
SELECT entity_id, id AS version_id, location, valid, since, prominence
FROM city_version WHERE current;

CREATE VIEW map_relation AS
SELECT id, subject_id, object_id, type, period AS valid, attributes
FROM entity_relation, LATERAL unnest(shown) AS period
WHERE holds;

CREATE OR REPLACE VIEW map_territory AS
SELECT t.id, t.entity_id, realm.id AS realm_id, period AS valid, t.geom, t.area_km2, t.composed,
  t.border_precision
FROM territory_version t
JOIN entity e ON e.id = t.entity_id AND e.status = 'published' AND e.kind <> 'group'
CROSS JOIN LATERAL unnest(t.shown) AS period
LEFT JOIN LATERAL (
  SELECT r.object_id AS id
  FROM entity_relation r
  JOIN territory_version o ON o.entity_id = r.object_id
    AND o.status = 'published' AND o.hypothesis = 'main' AND o.shown @> lower(period)
  WHERE r.subject_id = t.entity_id AND r.type = 'part_of' AND r.holds AND r.shown @> lower(period)
  ORDER BY o.area_km2 DESC, o.entity_id
  LIMIT 1
) realm ON true
WHERE t.status = 'published' AND t.hypothesis = 'main';

-- Null until the sources have been imported whole. They are not imported again afterwards.
ALTER TABLE map_update ADD COLUMN imported_at timestamptz;
UPDATE map_update SET imported_at = now() WHERE EXISTS (SELECT FROM city_version);

-- The import left some cities without a state, such as the Vatican, and did not say so anywhere.
WITH alone AS MATERIALIZED (
  SELECT * FROM (
    SELECT c.entity_id AS city_id, location, datemultirange(c.valid) - coalesce((
      SELECT range_agg(r.valid) FROM entity_relation r
      WHERE r.subject_id = c.entity_id AND r.type = 'located_in'
    ), '{}') AS years
    FROM city c
  ) AS rest WHERE NOT isempty(years)
), missing AS (
  SELECT city_id, entity_id AS state_id, range_agg(period) AS years
  FROM alone JOIN territory_version t
    -- As far as the import looked for one. The box, in degrees, is to use the index.
    ON t.valid && alone.years
    AND t.geom && ST_Expand(location, 20000 / 111000.0 / greatest(cos(radians(ST_Y(location))), 0.1))
    AND ST_DWithin(t.geom::geography, location::geography, 20000)
  JOIN entity e ON e.id = entity_id AND e.status = 'published' AND e.kind <> 'group'
  CROSS JOIN LATERAL unnest(alone.years * datemultirange(t.valid)) AS period
  WHERE t.status = 'published' AND t.hypothesis = 'main' AND NOT t.composed
  GROUP BY city_id, entity_id
), denial AS (
  SELECT gen_random_uuid() AS id, city_id, state_id, unnest(years) AS valid FROM missing
), saved AS (
  INSERT INTO entity_relation (id, subject_id, object_id, type, valid, holds)
  SELECT id, city_id, state_id, 'located_in', valid, false FROM denial
)
INSERT INTO citation (source_id, entity_relation_id, locator)
SELECT s.id, denial.id, e.wikidata_id || ', P17'
FROM denial JOIN entity e ON e.id = city_id JOIN source s ON s.code = 'wikidata';
