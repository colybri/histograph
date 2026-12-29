-- The routes that advance, like a voyage, with their branches, their stages and their stops, and
-- the ones who took part in them without being a state. The movements of the campaigns say what
-- they go over, so that they are drawn like the legs of the routes.

ALTER TABLE route_version
  -- False if it was in use for some years, like a road.
  ADD COLUMN journey boolean NOT NULL DEFAULT false,
  -- The one of the dates of its legs and its stops. It only matters with a month.
  ADD COLUMN calendar text NOT NULL DEFAULT 'gregorian' CHECK (calendar IN ('julian', 'gregorian')),
  ADD CHECK (NOT journey OR kind <> 'river');
ALTER TABLE change_route
  ADD COLUMN journey boolean NOT NULL DEFAULT false,
  ADD COLUMN calendar text NOT NULL DEFAULT 'gregorian' CHECK (calendar IN ('julian', 'gregorian')),
  ADD CHECK (NOT journey OR kind <> 'river');

ALTER TABLE route_leg
  -- In Spanish. The legs with the same one go together.
  ADD COLUMN branch text CHECK (branch <> ''),
  ADD COLUMN stage text CHECK (stage <> ''),
  -- In EDTF and in the calendar of the route. Only in a journey, and then its years are theirs.
  ADD COLUMN departed text CHECK (departed <> ''),
  ADD COLUMN arrived text CHECK (arrived <> ''),
  -- Its own source. Null for the one of the route.
  ADD COLUMN source_title text CHECK (source_title <> ''),
  ADD COLUMN source_url text CHECK (source_url <> ''),
  ADD COLUMN locator text,
  ADD CHECK ((departed IS NULL) = (arrived IS NULL)),
  ADD CHECK ((source_title IS NULL) = (locator IS NULL) AND (source_title IS NOT NULL OR source_url IS NULL));
ALTER TABLE change_route_leg
  ADD COLUMN branch text CHECK (branch <> ''),
  ADD COLUMN stage text CHECK (stage <> ''),
  ADD COLUMN departed text CHECK (departed <> ''),
  ADD COLUMN arrived text CHECK (arrived <> ''),
  ADD COLUMN source_title text CHECK (source_title <> ''),
  ADD COLUMN source_url text CHECK (source_url <> ''),
  ADD COLUMN locator text,
  ADD CHECK ((departed IS NULL) = (arrived IS NULL)),
  ADD CHECK ((source_title IS NULL) = (locator IS NULL) AND (source_title IS NOT NULL OR source_url IS NULL));

-- Who took part in it: a state, or a person or a people by their name, in Spanish.
ALTER TABLE route_state
  ALTER COLUMN entity_id DROP NOT NULL,
  ADD COLUMN name text CHECK (name <> ''),
  -- Null if nobody has said it: the state had it, or used it.
  ADD COLUMN role text CHECK (role IN ('controlled', 'built', 'promoted', 'travelled', 'suffered')),
  ADD CHECK (num_nonnulls(entity_id, name) = 1);
ALTER TABLE change_route_state
  ALTER COLUMN entity_id DROP NOT NULL,
  ADD COLUMN name text CHECK (name <> ''),
  ADD COLUMN role text CHECK (role IN ('controlled', 'built', 'promoted', 'travelled', 'suffered')),
  ADD CHECK (num_nonnulls(entity_id, name) = 1);

-- In order.
CREATE TABLE route_stop (
  version_id uuid NOT NULL REFERENCES route_version ON DELETE CASCADE,
  position smallint NOT NULL,
  role text NOT NULL CHECK (role IN ('origin', 'stop', 'destination')),
  -- A city or a site of the map, which gives it its name and its place.
  entity_id uuid REFERENCES entity,
  -- Without one. The name is in Spanish.
  name text CHECK (name <> ''),
  location geometry(Point, 4326),
  -- In EDTF and in the calendar of the route.
  dated text CHECK (dated <> ''),
  PRIMARY KEY (version_id, position),
  CHECK ((entity_id IS NULL) = (name IS NOT NULL) AND (name IS NULL) = (location IS NULL))
);
CREATE TABLE change_route_stop (
  change_id uuid NOT NULL REFERENCES change_route ON DELETE CASCADE,
  position smallint NOT NULL,
  role text NOT NULL CHECK (role IN ('origin', 'stop', 'destination')),
  -- Without a foreign key, like the entity of the change.
  entity_id uuid,
  name text CHECK (name <> ''),
  location geometry(Point, 4326),
  dated text CHECK (dated <> ''),
  PRIMARY KEY (change_id, position),
  CHECK ((entity_id IS NULL) = (name IS NOT NULL) AND (name IS NULL) = (location IS NULL))
);

-- The ones of before were drawn as if they all went by land.
ALTER TABLE campaign_movement
  ADD COLUMN medium text NOT NULL DEFAULT 'land' CHECK (medium IN ('land', 'sea', 'river', 'rail'));
ALTER TABLE change_campaign_movement
  ADD COLUMN medium text NOT NULL DEFAULT 'land' CHECK (medium IN ('land', 'sea', 'river', 'rail'));

CREATE OR REPLACE VIEW route AS
SELECT route_id AS id, v.id AS version_id, slug, v.kind, name_es, name_en, valid, description,
  resource, subtype, other_kinds, s.name AS subtype_name, journey, calendar
FROM route_version v LEFT JOIN route_subtype s ON s.code = v.subtype
WHERE current AND holds;
