-- Wars and other conflicts, which last for a time and can be part of a larger one. Like the events,
-- they are not an entity: each change adds a version, and the last one replaces the others whole.
CREATE TABLE war_version (
  id uuid PRIMARY KEY,
  war_id uuid NOT NULL,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('war', 'civil_war', 'revolt', 'other')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  -- As in the events: the days, and the date as its source gives it.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  -- The `war_id` of the larger one. Without a foreign key, because that war can leave the map and
  -- come back. Undoing changes can also close a circle, so nobody can count on there being an end.
  parent_id uuid CHECK (parent_id <> war_id),
  -- In Spanish.
  result text CHECK (result <> ''),
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that it never happened.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX war_version_current ON war_version (war_id) WHERE current;
CREATE UNIQUE INDEX war_version_slug ON war_version (slug) WHERE current;

CREATE TABLE war_side (
  version_id uuid NOT NULL REFERENCES war_version ON DELETE CASCADE,
  position smallint NOT NULL,
  -- In Spanish.
  name text NOT NULL CHECK (name <> ''),
  won boolean NOT NULL,
  PRIMARY KEY (version_id, position)
);

-- The same one can be in both sides, in different years.
CREATE TABLE war_member (
  version_id uuid NOT NULL,
  side smallint NOT NULL,
  position smallint NOT NULL,
  -- In Spanish. Some are not a state of the map.
  name text NOT NULL CHECK (name <> ''),
  entity_id uuid REFERENCES entity ON DELETE SET NULL,
  -- In EDTF and in the calendar of the war. Null for its first and its last day.
  joined text CHECK (joined <> ''),
  withdrew text CHECK (withdrew <> ''),
  PRIMARY KEY (version_id, side, position),
  FOREIGN KEY (version_id, side) REFERENCES war_side ON DELETE CASCADE
);

ALTER TABLE citation
  ADD COLUMN war_version_id uuid REFERENCES war_version ON DELETE CASCADE,
  DROP CONSTRAINT citation_check,
  ADD CONSTRAINT citation_check CHECK (num_nonnulls(
    territory_version_id, entity_relation_id, city_version_id, dispute_version_id,
    place_name_version_id, route_version_id, event_version_id, war_version_id
  ) = 1);
CREATE INDEX citation_war ON citation (war_version_id);

-- What the map shows.
CREATE VIEW war AS
SELECT war_id AS id, id AS version_id, slug, kind, name_es, name_en, valid, dated, calendar,
  parent_id, result
FROM war_version WHERE current AND holds;

-- The war of a battle or a treaty. If it leaves the map, they stay, without it.
ALTER TABLE event_version ADD COLUMN war_id uuid;
-- How a battle was fought: a landing is of several forms. Empty if nobody has said it.
ALTER TABLE event_version ADD COLUMN forms text[] NOT NULL DEFAULT '{}'
  CHECK (forms <@ ARRAY['land', 'naval', 'air', 'bombardment'] AND (kind = 'battle' OR forms = '{}'));
-- The `event_id` of the siege that a battle was part of. Without a foreign key, like the war.
ALTER TABLE event_version ADD COLUMN siege_id uuid
  CHECK (siege_id <> event_id AND (kind = 'battle' OR siege_id IS NULL));
CREATE OR REPLACE VIEW event AS
SELECT event_id AS id, id AS version_id, slug, kind, name_es, name_en, valid, dated, calendar,
  location, current_entity(place_id) AS place_id, result, war_id, forms, siege_id
FROM event_version WHERE current AND holds;
ALTER TABLE change_dated_event ADD COLUMN war_id uuid;
ALTER TABLE change_dated_event ADD COLUMN forms text[] NOT NULL DEFAULT '{}'
  CHECK (forms <@ ARRAY['land', 'naval', 'air', 'bombardment'] AND (kind = 'battle' OR forms = '{}'));
ALTER TABLE change_dated_event ADD COLUMN siege_id uuid
  CHECK (kind = 'battle' OR siege_id IS NULL);

-- The `entity_id` of the change is the war that it replaces.
CREATE TABLE change_war (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('war', 'civil_war', 'revolt', 'other')),
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  parent_id uuid,
  result text CHECK (result <> ''),
  -- False to take it from the map.
  holds boolean NOT NULL
);

CREATE TABLE change_war_side (
  change_id uuid NOT NULL REFERENCES change_war ON DELETE CASCADE,
  position smallint NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  won boolean NOT NULL,
  PRIMARY KEY (change_id, position)
);

CREATE TABLE change_war_member (
  change_id uuid NOT NULL,
  side smallint NOT NULL,
  position smallint NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  -- Without a foreign key, like the entity of the change.
  entity_id uuid,
  joined text CHECK (joined <> ''),
  withdrew text CHECK (withdrew <> ''),
  PRIMARY KEY (change_id, side, position),
  FOREIGN KEY (change_id, side) REFERENCES change_war_side ON DELETE CASCADE
);
