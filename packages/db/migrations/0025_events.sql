-- What happened in a place on a date: battles, sieges, treaties. They are not an entity, and they
-- are edited like the disputes: each change adds a version, and the last one replaces the others
-- whole.
CREATE TABLE event_version (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('battle', 'siege', 'treaty', 'other')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  -- The days in which it can have happened, in the Gregorian calendar.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- The date as its source gives it, in EDTF and in the calendar of the source.
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  -- Approximate.
  location geometry(Point, 4326) NOT NULL,
  -- The city where it happened, if it is on the map.
  place_id uuid REFERENCES entity ON DELETE SET NULL,
  -- In Spanish.
  result text CHECK (result <> ''),
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that it never happened.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX event_version_current ON event_version (event_id) WHERE current;
CREATE UNIQUE INDEX event_version_slug ON event_version (slug) WHERE current;

CREATE TABLE event_party (
  version_id uuid NOT NULL REFERENCES event_version ON DELETE CASCADE,
  position smallint NOT NULL,
  role text NOT NULL CHECK (role IN ('attacker', 'defender', 'signatory', 'mediator', 'other')),
  -- In Spanish. Some are not a state of the map, such as some rebels.
  name text NOT NULL CHECK (name <> ''),
  entity_id uuid REFERENCES entity ON DELETE SET NULL,
  -- Who led it, until the people have their own page.
  leaders text CHECK (leaders <> ''),
  won boolean NOT NULL,
  PRIMARY KEY (version_id, position)
);

ALTER TABLE citation
  ADD COLUMN event_version_id uuid REFERENCES event_version ON DELETE CASCADE,
  DROP CONSTRAINT citation_check,
  ADD CONSTRAINT citation_check CHECK (num_nonnulls(
    territory_version_id, entity_relation_id, city_version_id, dispute_version_id,
    place_name_version_id, route_version_id, event_version_id
  ) = 1);
CREATE INDEX citation_event ON citation (event_version_id);

-- What the map shows. The entities that were merged give way to the one that took them.
CREATE VIEW event AS
SELECT event_id AS id, id AS version_id, slug, kind, name_es, name_en, valid, dated, calendar,
  location, current_entity(place_id) AS place_id, result
FROM event_version WHERE current AND holds;

-- The `entity_id` of the change is the event that it replaces. `change_event` is another thing: the
-- history of the change.
CREATE TABLE change_dated_event (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('battle', 'siege', 'treaty', 'other')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  location geometry(Point, 4326) NOT NULL,
  -- Without a foreign key, like the entity of the change.
  place_id uuid,
  result text CHECK (result <> ''),
  -- False to take it from the map.
  holds boolean NOT NULL
);

CREATE TABLE change_dated_event_party (
  change_id uuid NOT NULL REFERENCES change_dated_event ON DELETE CASCADE,
  position smallint NOT NULL,
  role text NOT NULL CHECK (role IN ('attacker', 'defender', 'signatory', 'mediator', 'other')),
  name text NOT NULL CHECK (name <> ''),
  entity_id uuid,
  leaders text CHECK (leaders <> ''),
  won boolean NOT NULL,
  PRIMARY KEY (change_id, position)
);
