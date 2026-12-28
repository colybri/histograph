-- A site is a place with remains that is not a city, such as a necropolis or a mine. It is an entity
-- of its own, with its own layer of the map, and has what a city has: a point and some years. So both
-- keep them in the same tables, and `entity.kind` tells them apart.
ALTER TABLE change
  -- Whether the new entity of a change of a city is a site.
  ADD COLUMN new_site boolean NOT NULL DEFAULT false,
  -- Whether the new state is an archaeological culture.
  ADD COLUMN new_culture boolean NOT NULL DEFAULT false,
  ADD COLUMN new_description text CHECK (new_description <> ''),
  ADD CHECK (new_name_es IS NOT NULL OR NOT (new_site OR new_culture)),
  ADD CHECK (new_name_es IS NOT NULL OR new_description IS NULL),
  ADD CHECK (num_nonnulls(nullif(new_region, false), nullif(new_site, false), nullif(new_culture, false)) <= 1);

ALTER TABLE relation_type
  -- Whether a site can also be its subject, instead of a city.
  ADD COLUMN sites boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT sites OR subject_kind = 'city');
UPDATE relation_type SET sites = true WHERE code = 'located_in';

-- An archaeological culture is on the map like any state. The label only says that its name and its
-- borders come from its remains, and not from what it said of itself.
ALTER TABLE entity
  ADD COLUMN is_culture boolean NOT NULL DEFAULT false,
  -- What the card says of it, in Spanish. Null for what has none.
  ADD COLUMN description text CHECK (description <> ''),
  ADD CHECK (NOT is_culture OR kind = 'polity');
ALTER TABLE kind_version
  ADD COLUMN is_culture boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT is_culture OR kind = 'polity');
ALTER TABLE change_kind
  ADD COLUMN is_culture boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT is_culture OR kind = 'polity');

-- Like a colour, a description has no years: the last one is the one of `entity`. Null in the one
-- that takes it away.
CREATE TABLE description_version (
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  layer bigint NOT NULL,
  description text CHECK (description <> ''),
  change_id uuid NOT NULL REFERENCES change,
  PRIMARY KEY (entity_id, layer)
);
CREATE TABLE change_description (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  -- The years that the entity had on the map when it was saved, only to show them.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  description text CHECK (description <> '')
);

-- What happened in each stage of a state.
ALTER TABLE stage ADD COLUMN description text CHECK (description <> '');
ALTER TABLE change_stage ADD COLUMN description text CHECK (description <> '');
