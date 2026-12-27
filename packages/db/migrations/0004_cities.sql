-- Cities: where they are, since when they are known, and the state that they belong to each year.
CREATE TABLE city (
  entity_id uuid PRIMARY KEY REFERENCES entity ON DELETE CASCADE,
  location geometry(Point, 4326) NOT NULL,
  -- From the first year that the source gives to the last one, or to the end of the map.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- What happened in the first year: it was founded, someone wrote about it, a period that
  -- archaeologists found there began, a known person was born or died there, or it was a capital.
  since text NOT NULL CHECK (since IN ('founded', 'recorded', 'occupied', 'person', 'capital')),
  -- In how many languages Wikipedia describes it. The map shows the best known ones first.
  prominence integer NOT NULL CHECK (prominence >= 0),
  import_batch_id uuid REFERENCES import_batch
);

ALTER TABLE citation ADD COLUMN city_id uuid REFERENCES city ON DELETE CASCADE;
ALTER TABLE citation DROP CONSTRAINT citation_check;
ALTER TABLE citation ADD CONSTRAINT citation_check
  CHECK (num_nonnulls(territory_version_id, entity_relation_id, city_id) = 1);
CREATE INDEX citation_city ON citation (city_id);

INSERT INTO relation_type (code, subject_kind, object_kind) VALUES
  ('located_in', 'city', 'polity'),
  ('capital_of', 'city', 'polity');

-- To find, and to delete, what an entity has.
CREATE INDEX territory_version_entity ON territory_version (entity_id);
CREATE INDEX entity_relation_subject ON entity_relation (subject_id);
