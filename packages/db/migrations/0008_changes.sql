-- What members propose. A change waits here until it is published, and stays here afterwards:
-- importing the sources again would lose it, so it is applied again. See ADR 0013.

CREATE TABLE change (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'rejected')),
  author_id uuid NOT NULL REFERENCES member,
  -- Without a foreign key, because an import deletes the entities and creates them again with the same id.
  entity_id uuid,
  -- Or a state that does not exist yet.
  new_name_es text CHECK (new_name_es <> ''),
  new_name_en text CHECK (new_name_en <> ''),
  new_wikidata_id text CHECK (new_wikidata_id ~ '^Q[1-9][0-9]*$'),
  source_title text NOT NULL CHECK (source_title <> ''),
  source_url text CHECK (source_url ~ '^https?://'),
  locator text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(entity_id, new_name_es) = 1)
);
CREATE INDEX change_updated ON change (updated_at DESC);

-- In those years, the state had these borders. They replace the ones that it has on the map.
CREATE TABLE change_territory (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  geom geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_km2 double precision NOT NULL GENERATED ALWAYS AS (ST_Area(geom::geography) / 1e6) STORED,
  border_precision text NOT NULL CHECK (border_precision IN ('approximate', 'moderate', 'legal'))
);
