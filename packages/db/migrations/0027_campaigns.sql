-- The campaigns of a war: the way of an army of one of its sides, movement by movement. Like the
-- wars, they are not an entity: each change adds a version, and the last one replaces the others.

-- What a side is known by from outside its war. It stays when someone edits the war, whatever its
-- new name or place is.
ALTER TABLE war_side ADD COLUMN side_id uuid;
UPDATE war_side s SET side_id = md5(v.war_id::text || s.position)::uuid
FROM war_version v WHERE v.id = s.version_id;
ALTER TABLE war_side ALTER COLUMN side_id SET NOT NULL, ADD UNIQUE (version_id, side_id);
ALTER TABLE change_war_side ADD COLUMN side_id uuid;
-- The change that adds a war gives it its own id.
UPDATE change_war_side s SET side_id = md5(coalesce(c.entity_id, c.id)::text || s.position)::uuid
FROM change c WHERE c.id = s.change_id;
ALTER TABLE change_war_side ALTER COLUMN side_id SET NOT NULL, ADD UNIQUE (change_id, side_id);

CREATE TABLE campaign_version (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL,
  slug text NOT NULL,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  -- As in the events: the days, and the date as its source gives it.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  -- Without foreign keys, because the war can leave the map and come back, and its sides change.
  war_id uuid,
  side_id uuid,
  -- Whose army it was, in Spanish: the side, as it was called when someone chose it.
  side_name text NOT NULL CHECK (side_name <> ''),
  leaders text CHECK (leaders <> ''),
  -- In Spanish.
  result text CHECK (result <> ''),
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that it never happened.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change,
  CHECK ((war_id IS NULL) = (side_id IS NULL))
);
CREATE UNIQUE INDEX campaign_version_current ON campaign_version (campaign_id) WHERE current;
CREATE UNIQUE INDEX campaign_version_slug ON campaign_version (slug) WHERE current;

-- One after the other, because it is the way of one army.
CREATE TABLE campaign_movement (
  version_id uuid NOT NULL REFERENCES campaign_version ON DELETE CASCADE,
  position smallint NOT NULL,
  -- In Spanish.
  name text CHECK (name <> ''),
  -- Approximate, and in the direction of the army.
  geom geometry(LineString, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  -- In EDTF and in the calendar of the campaign.
  departed text NOT NULL CHECK (departed <> ''),
  arrived text NOT NULL CHECK (arrived <> ''),
  -- Its own source: the one of the campaign, unless someone has given another.
  source_title text NOT NULL CHECK (source_title <> ''),
  source_url text CHECK (source_url <> ''),
  locator text NOT NULL,
  PRIMARY KEY (version_id, position)
);

-- The battles, sieges and other events of a campaign. One can be in the campaigns of both sides.
CREATE TABLE campaign_event (
  version_id uuid NOT NULL REFERENCES campaign_version ON DELETE CASCADE,
  -- Without a foreign key, like the war.
  event_id uuid NOT NULL,
  PRIMARY KEY (version_id, event_id)
);

ALTER TABLE citation
  ADD COLUMN campaign_version_id uuid REFERENCES campaign_version ON DELETE CASCADE,
  DROP CONSTRAINT citation_check,
  ADD CONSTRAINT citation_check CHECK (num_nonnulls(
    territory_version_id, entity_relation_id, city_version_id, dispute_version_id,
    place_name_version_id, route_version_id, event_version_id, war_version_id, campaign_version_id
  ) = 1);
CREATE INDEX citation_campaign ON citation (campaign_version_id);

-- What the map shows.
CREATE VIEW campaign AS
SELECT campaign_id AS id, id AS version_id, slug, name_es, name_en, valid, dated, calendar, war_id,
  side_id, side_name, leaders, result
FROM campaign_version WHERE current AND holds;

-- The `entity_id` of the change is the campaign that it replaces.
CREATE TABLE change_campaign (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  dated text NOT NULL CHECK (dated <> ''),
  calendar text NOT NULL CHECK (calendar IN ('julian', 'gregorian')),
  war_id uuid,
  side_id uuid,
  side_name text NOT NULL CHECK (side_name <> ''),
  leaders text CHECK (leaders <> ''),
  result text CHECK (result <> ''),
  -- False to take it from the map.
  holds boolean NOT NULL,
  CHECK ((war_id IS NULL) = (side_id IS NULL))
);

CREATE TABLE change_campaign_movement (
  change_id uuid NOT NULL REFERENCES change_campaign ON DELETE CASCADE,
  position smallint NOT NULL,
  name text CHECK (name <> ''),
  geom geometry(LineString, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  departed text NOT NULL CHECK (departed <> ''),
  arrived text NOT NULL CHECK (arrived <> ''),
  -- Null for the source of the change.
  source_title text CHECK (source_title <> ''),
  source_url text CHECK (source_url <> ''),
  locator text,
  PRIMARY KEY (change_id, position),
  CHECK ((source_title IS NULL) = (locator IS NULL) AND (source_title IS NOT NULL OR source_url IS NULL))
);

CREATE TABLE change_campaign_event (
  change_id uuid NOT NULL REFERENCES change_campaign ON DELETE CASCADE,
  event_id uuid NOT NULL,
  PRIMARY KEY (change_id, event_id)
);
