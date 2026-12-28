-- Roads, rivers and trade routes. They are not an entity: each one has a name, some years and one or
-- several legs, which are lines with their own years. They are edited like the disputes: each change
-- adds a version, and the last one replaces the others whole.
CREATE TABLE route_version (
  id uuid PRIMARY KEY,
  route_id uuid NOT NULL,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('road', 'river', 'trade')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that the route was never there.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX route_version_current ON route_version (route_id) WHERE current;
CREATE UNIQUE INDEX route_version_slug ON route_version (slug) WHERE current;

CREATE TABLE route_leg (
  version_id uuid NOT NULL REFERENCES route_version ON DELETE CASCADE,
  position smallint NOT NULL,
  -- Approximate.
  geom geometry(LineString, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  valid daterange NOT NULL CHECK (NOT isempty(valid)),
  PRIMARY KEY (version_id, position)
);

-- The states that it belonged to, or that used it.
CREATE TABLE route_state (
  version_id uuid NOT NULL REFERENCES route_version ON DELETE CASCADE,
  position smallint NOT NULL,
  entity_id uuid NOT NULL REFERENCES entity,
  valid daterange NOT NULL CHECK (NOT isempty(valid)),
  PRIMARY KEY (version_id, position)
);

ALTER TABLE citation
  ADD COLUMN route_version_id uuid REFERENCES route_version ON DELETE CASCADE,
  DROP CONSTRAINT citation_check,
  ADD CONSTRAINT citation_check CHECK (num_nonnulls(
    territory_version_id, entity_relation_id, city_version_id, dispute_version_id,
    place_name_version_id, route_version_id
  ) = 1);
CREATE INDEX citation_route ON citation (route_version_id);

-- What the map shows.
CREATE VIEW route AS
SELECT route_id AS id, id AS version_id, slug, kind, name_es, name_en, valid
FROM route_version WHERE current AND holds;

-- The `entity_id` of the change is the route that it replaces.
CREATE TABLE change_route (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('road', 'river', 'trade')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- False to take it from the map.
  holds boolean NOT NULL
);

CREATE TABLE change_route_leg (
  change_id uuid NOT NULL REFERENCES change_route ON DELETE CASCADE,
  position smallint NOT NULL,
  geom geometry(LineString, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  -- Null for all the years of the route.
  valid daterange CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  PRIMARY KEY (change_id, position)
);

CREATE TABLE change_route_state (
  change_id uuid NOT NULL REFERENCES change_route ON DELETE CASCADE,
  position smallint NOT NULL,
  -- Without a foreign key, like the entity of the change.
  entity_id uuid NOT NULL,
  -- Null for all the years of the route.
  valid daterange CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  PRIMARY KEY (change_id, position)
);
