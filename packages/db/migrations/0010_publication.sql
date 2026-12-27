-- Review and publication of the changes. The worker applies the published ones to the tables of
-- the map, in order, and can take them all back: to undo one, or before an import. See ADR 0013.

ALTER TABLE change DROP CONSTRAINT change_status_check;
ALTER TABLE change ADD CONSTRAINT change_status_check
  CHECK (status IN ('draft', 'review', 'published', 'rejected', 'undone'));
ALTER TABLE change
  ADD COLUMN published_at timestamptz,
  -- When it reached the tables of the map. Null again once it is undone.
  ADD COLUMN applied_at timestamptz,
  -- Why the worker could not apply it.
  ADD COLUMN problem text CHECK (problem IN ('no_land', 'no_entity', 'no_years', 'failed')),
  ADD CHECK (status <> 'published' OR published_at IS NOT NULL);

CREATE TABLE change_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  change_id uuid NOT NULL REFERENCES change ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES member,
  step text NOT NULL CHECK (step IN ('submit', 'reopen', 'reject', 'publish', 'undo')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX change_event_change ON change_event (change_id);

-- What a change made. A state or a city that it adds takes the id of the change.
ALTER TABLE entity ADD COLUMN change_id uuid REFERENCES change;
ALTER TABLE source ADD COLUMN change_id uuid REFERENCES change;
ALTER TABLE territory_version ADD COLUMN change_id uuid REFERENCES change;
ALTER TABLE entity_relation ADD COLUMN change_id uuid REFERENCES change;
CREATE INDEX territory_version_change ON territory_version (change_id) WHERE change_id IS NOT NULL;
CREATE INDEX entity_relation_change ON entity_relation (change_id) WHERE change_id IS NOT NULL;

-- What was there before, as it was imported. The territories wait in their own table, with the
-- hypothesis "replaced". `citations` is a list of {source_id, locator}.
CREATE TABLE replaced_relation (
  id uuid PRIMARY KEY,
  subject_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  object_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  type text NOT NULL REFERENCES relation_type,
  valid daterange NOT NULL,
  attributes jsonb NOT NULL,
  import_batch_id uuid REFERENCES import_batch ON DELETE CASCADE,
  citations jsonb NOT NULL
);
CREATE TABLE replaced_city (
  entity_id uuid PRIMARY KEY REFERENCES entity ON DELETE CASCADE,
  location geometry(Point, 4326) NOT NULL,
  valid daterange NOT NULL,
  since text NOT NULL,
  citations jsonb NOT NULL
);

-- To leave the sea out of the borders that members draw. The seed fills it.
CREATE TABLE sea (geom geometry(Geometry, 4326) NOT NULL);
CREATE INDEX sea_geom ON sea USING gist (geom);

-- One row: what the tables of the map have and its files do not have yet.
CREATE TABLE map_update (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  pending boolean NOT NULL DEFAULT false,
  -- The years whose borders have changed.
  years datemultirange NOT NULL DEFAULT '{}'
);
INSERT INTO map_update DEFAULT VALUES;
