-- Entities, their names, territories and relations over time, and where each fact comes from.
-- The model is described in docs/architecture/data-model.md.

CREATE TABLE source (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  version text NOT NULL,
  url text NOT NULL,
  license text NOT NULL,
  attribution text NOT NULL
);

CREATE TABLE import_batch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES source,
  checksum text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE entity (
  id uuid PRIMARY KEY,
  kind text NOT NULL,
  slug text NOT NULL UNIQUE,
  wikidata_id text CHECK (wikidata_id ~ '^Q[1-9][0-9]*$'),
  status text NOT NULL CHECK (status IN ('draft', 'review', 'published')),
  -- Its colour on the map: one of 12 hues and one of 3 shades, which tells apart the members of a realm.
  hue smallint NOT NULL DEFAULT 0 CHECK (hue BETWEEN 0 AND 11),
  shade smallint NOT NULL DEFAULT 1 CHECK (shade BETWEEN 0 AND 2)
);

CREATE TABLE entity_name (
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  lang text NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  valid daterange NOT NULL DEFAULT '(,)' CHECK (NOT isempty(valid)),
  EXCLUDE USING gist (entity_id WITH =, lang WITH =, valid WITH &&)
);

CREATE TABLE territory_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  hypothesis text NOT NULL DEFAULT 'main',
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid)),
  -- Null when the source does not say how exact its dates are.
  date_precision text CHECK (date_precision IN ('day', 'month', 'year', 'decade', 'century')),
  geom geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_km2 double precision NOT NULL GENERATED ALWAYS AS (ST_Area(geom::geography) / 1e6) STORED,
  border_precision text NOT NULL CHECK (border_precision IN ('approximate', 'moderate', 'legal')),
  -- The sum of the territories of its members. The map draws those, and only the outline of this one.
  composed boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('draft', 'review', 'published')),
  import_batch_id uuid REFERENCES import_batch,
  CONSTRAINT territory_no_overlap EXCLUDE USING gist (
    entity_id WITH =,
    hypothesis WITH =,
    valid WITH &&
  ) WHERE (status = 'published')
);
CREATE INDEX territory_version_valid ON territory_version USING gist (valid);
CREATE INDEX territory_version_geom ON territory_version USING gist (geom, valid);
CREATE INDEX territory_version_import ON territory_version (import_batch_id);

CREATE TABLE relation_type (
  code text PRIMARY KEY,
  subject_kind text NOT NULL,
  object_kind text NOT NULL
);

CREATE TABLE entity_relation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  object_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  type text NOT NULL REFERENCES relation_type,
  valid daterange NOT NULL CHECK (NOT isempty(valid)),
  attributes jsonb NOT NULL DEFAULT '{}',
  import_batch_id uuid REFERENCES import_batch,
  CHECK (subject_id <> object_id),
  EXCLUDE USING gist (subject_id WITH =, object_id WITH =, type WITH =, valid WITH &&)
);
CREATE INDEX entity_relation_object ON entity_relation (object_id);
CREATE INDEX entity_relation_import ON entity_relation (import_batch_id);

CREATE TABLE citation (
  source_id uuid NOT NULL REFERENCES source,
  territory_version_id uuid REFERENCES territory_version ON DELETE CASCADE,
  entity_relation_id uuid REFERENCES entity_relation ON DELETE CASCADE,
  locator text NOT NULL,
  CHECK (num_nonnulls(territory_version_id, entity_relation_id) = 1)
);
CREATE INDEX citation_territory_version ON citation (territory_version_id);
CREATE INDEX citation_entity_relation ON citation (entity_relation_id);

-- "group" is a name that historians give to independent states, such as the Warring States.
INSERT INTO relation_type (code, subject_kind, object_kind) VALUES
  ('part_of', 'polity', 'polity'),
  ('belongs_to_group', 'polity', 'group'),
  ('vassal_of', 'polity', 'polity'),
  ('nominal_vassal_of', 'polity', 'polity'),
  ('allied_with', 'polity', 'polity'),
  ('personal_union_with', 'polity', 'polity');

-- What the map draws. A member of a realm takes its colour from it, and with several, from the largest.
CREATE VIEW map_territory AS
SELECT t.id, t.entity_id, realm.id AS realm_id, t.valid, t.geom, t.area_km2, t.composed
FROM territory_version t
JOIN entity e ON e.id = t.entity_id AND e.status = 'published' AND e.kind <> 'group'
LEFT JOIN LATERAL (
  SELECT r.object_id AS id
  FROM entity_relation r
  JOIN territory_version o ON o.entity_id = r.object_id
    AND o.status = 'published' AND o.hypothesis = 'main' AND o.valid @> lower(t.valid)
  WHERE r.subject_id = t.entity_id AND r.type = 'part_of' AND r.valid @> lower(t.valid)
  ORDER BY o.area_km2 DESC, o.entity_id
  LIMIT 1
) realm ON true
WHERE t.status = 'published' AND t.hypothesis = 'main';
