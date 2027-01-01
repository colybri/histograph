-- What was taken along each route, its figures, the larger route and the war that it was part of,
-- and why the people of a migration left.

ALTER TABLE route_version
  -- The `route_id` of the larger one. Without a foreign key, like the one of the war, because they
  -- can leave the map and come back.
  ADD COLUMN parent_id uuid CHECK (parent_id <> route_id),
  ADD COLUMN war_id uuid,
  ADD COLUMN causes text[] NOT NULL DEFAULT '{}'
    CHECK (causes <@ ARRAY['climatic', 'economic', 'war', 'forced']);
ALTER TABLE change_route
  ADD COLUMN parent_id uuid,
  ADD COLUMN war_id uuid,
  ADD COLUMN causes text[] NOT NULL DEFAULT '{}'
    CHECK (causes <@ ARRAY['climatic', 'economic', 'war', 'forced']);

-- In order. The first one is also in `resource`, for the programs of before.
CREATE TABLE route_good (
  version_id uuid NOT NULL REFERENCES route_version ON DELETE CASCADE,
  position smallint NOT NULL,
  -- In Spanish.
  name text NOT NULL CHECK (name <> ''),
  -- From where the route starts to where it ends, or the other way. None if nobody has said it.
  direction text NOT NULL DEFAULT 'none'
    CHECK (direction IN ('forward', 'backward', 'both', 'none')),
  -- The position of the only leg that it went along. Null for all of them.
  leg smallint,
  PRIMARY KEY (version_id, position)
);
CREATE TABLE change_route_good (
  change_id uuid NOT NULL REFERENCES change_route ON DELETE CASCADE,
  position smallint NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  direction text NOT NULL DEFAULT 'none'
    CHECK (direction IN ('forward', 'backward', 'both', 'none')),
  leg smallint,
  PRIMARY KEY (change_id, position)
);
INSERT INTO route_good (version_id, position, name)
SELECT id, 0, resource FROM route_version WHERE resource <> '';
INSERT INTO change_route_good (change_id, position, name)
SELECT change_id, 0, resource FROM change_route WHERE resource <> '';

-- How many went along it, or how much.
CREATE TABLE route_figure (
  version_id uuid NOT NULL REFERENCES route_version ON DELETE CASCADE,
  position smallint NOT NULL,
  quantity numeric NOT NULL CHECK (quantity > 0),
  -- In Spanish, like «personas» or «toneladas de plata».
  unit text NOT NULL CHECK (unit <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid)),
  -- Its own source. Null for the one of the route.
  source_title text CHECK (source_title <> ''),
  source_url text CHECK (source_url <> ''),
  locator text,
  PRIMARY KEY (version_id, position),
  CHECK ((source_title IS NULL) = (locator IS NULL) AND (source_title IS NOT NULL OR source_url IS NULL))
);
CREATE TABLE change_route_figure (
  change_id uuid NOT NULL REFERENCES change_route ON DELETE CASCADE,
  position smallint NOT NULL,
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit text NOT NULL CHECK (unit <> ''),
  -- Null for all the years of the route.
  valid daterange CHECK (NOT isempty(valid)),
  source_title text CHECK (source_title <> ''),
  source_url text CHECK (source_url <> ''),
  locator text,
  PRIMARY KEY (change_id, position),
  CHECK ((source_title IS NULL) = (locator IS NULL) AND (source_title IS NOT NULL OR source_url IS NULL))
);

CREATE OR REPLACE VIEW route AS
SELECT route_id AS id, v.id AS version_id, slug, v.kind, name_es, name_en, valid, description,
  resource, subtype, other_kinds, s.name AS subtype_name, journey, calendar, parent_id, war_id,
  causes
FROM route_version v LEFT JOIN route_subtype s ON s.code = v.subtype
WHERE current AND holds;
