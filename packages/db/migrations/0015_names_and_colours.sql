-- The names and the colours are edited like the rest: each change adds a version on top of the
-- others. See ADR 0014.

ALTER TABLE entity_name RENAME TO name_version;
ALTER TABLE name_version
  ADD COLUMN layer bigint NOT NULL DEFAULT 0,
  ADD COLUMN shown datemultirange,
  ADD COLUMN change_id uuid REFERENCES change;
UPDATE name_version SET shown = datemultirange(valid);
ALTER TABLE name_version
  ALTER COLUMN shown SET NOT NULL,
  DROP CONSTRAINT entity_name_entity_id_lang_valid_excl,
  ADD CONSTRAINT name_no_overlap EXCLUDE USING gist (
    entity_id WITH =,
    lang WITH =,
    shown WITH &&
  ) DEFERRABLE;
CREATE TRIGGER show_whole_version BEFORE INSERT ON name_version
  FOR EACH ROW EXECUTE FUNCTION show_whole_version();

-- What everything reads, as with the other views of the map.
CREATE VIEW entity_name AS
SELECT entity_id, lang, name, period AS valid
FROM name_version, LATERAL unnest(shown) AS period;

-- A colour has no years: the last one is the one of `entity`. Here are all of them, since the
-- first change. The one from before it is in layer 0.
CREATE TABLE colour_version (
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  layer bigint NOT NULL,
  hue smallint NOT NULL CHECK (hue BETWEEN 0 AND 11),
  shade smallint NOT NULL CHECK (shade BETWEEN 0 AND 2),
  change_id uuid REFERENCES change,
  PRIMARY KEY (entity_id, layer)
);

-- In those years, it had these names. Null in the language that does not change.
CREATE TABLE change_name (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  name_es text CHECK (name_es <> ''),
  name_en text CHECK (name_en <> ''),
  CHECK (num_nonnulls(name_es, name_en) > 0)
);

CREATE TABLE change_colour (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  -- The years that the state had on the map when it was saved, only to show them.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  hue smallint NOT NULL CHECK (hue BETWEEN 0 AND 11),
  shade smallint NOT NULL CHECK (shade BETWEEN 0 AND 2)
);
