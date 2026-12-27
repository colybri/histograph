-- Land that several parties claim today, or claimed until recently. The map shows the dispute and
-- its sources over the borders, without choosing a version.
CREATE TABLE dispute (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text NOT NULL CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  geom geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  -- Where its dates and its parties are explained. The citation is the one of its shape.
  reference_url text NOT NULL CHECK (reference_url LIKE 'https://%')
);

CREATE TABLE dispute_party (
  dispute_id uuid NOT NULL REFERENCES dispute ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('controls', 'claims')),
  position smallint NOT NULL,
  -- In Spanish. Some parties are not a state of the map, such as Palestine.
  name text NOT NULL CHECK (name <> ''),
  entity_id uuid REFERENCES entity ON DELETE SET NULL,
  valid daterange NOT NULL CHECK (NOT isempty(valid)),
  PRIMARY KEY (dispute_id, position)
);

ALTER TABLE citation ADD COLUMN dispute_id uuid REFERENCES dispute ON DELETE CASCADE;
ALTER TABLE citation DROP CONSTRAINT citation_check;
ALTER TABLE citation ADD CONSTRAINT citation_check
  CHECK (num_nonnulls(territory_version_id, entity_relation_id, city_id, dispute_id) = 1);
CREATE INDEX citation_dispute ON citation (dispute_id);
