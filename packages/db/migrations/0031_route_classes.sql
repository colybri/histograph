-- The six classes of routes, their subtypes, and what each leg is like. A river keeps its place
-- here, but it is not a route: it has no class. `road` is the code of all that is transport and
-- communication. It keeps its name because the previous version of the code also reads it.

CREATE TABLE route_subtype (
  code text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('trade', 'military', 'exploration', 'migration', 'cultural', 'road')),
  -- In Spanish.
  name text NOT NULL CHECK (name <> ''),
  -- Added by a member, who can also take it away.
  custom boolean NOT NULL DEFAULT false,
  UNIQUE (code, kind),
  UNIQUE (kind, name)
);
INSERT INTO route_subtype (code, kind, name) VALUES
  ('caravan', 'trade', 'Caravanera'),
  ('maritime', 'trade', 'Marítima'),
  ('transhumance', 'trade', 'Trashumancia'),
  ('supply_line', 'military', 'Línea de abastecimiento'),
  ('naval_deployment', 'military', 'Despliegue naval'),
  ('voyage', 'exploration', 'Navegación'),
  ('land_expedition', 'exploration', 'Expedición terrestre'),
  ('expansion', 'migration', 'Expansión'),
  ('exodus', 'migration', 'Éxodo'),
  ('deportation', 'migration', 'Deportación'),
  ('slave_trade', 'migration', 'Trata'),
  ('pilgrimage', 'cultural', 'Peregrinación'),
  ('spread_of_ideas', 'cultural', 'Difusión de ideas'),
  ('spread_of_techniques', 'cultural', 'Difusión técnica'),
  ('paved_road', 'road', 'Calzada'),
  ('way', 'road', 'Camino'),
  ('post', 'road', 'Posta'),
  ('railway', 'road', 'Ferrocarril'),
  ('canal', 'road', 'Canal');

ALTER TABLE route_version
  DROP CONSTRAINT route_version_kind_check,
  ADD CONSTRAINT route_version_kind_check CHECK (kind IN ('road', 'river', 'trade', 'military', 'exploration', 'migration', 'cultural')),
  ADD COLUMN subtype text,
  -- The other classes that it also belongs to.
  ADD COLUMN other_kinds text[] NOT NULL DEFAULT '{}'
    CHECK (other_kinds <@ ARRAY['trade', 'military', 'exploration', 'migration', 'cultural', 'road']),
  ADD FOREIGN KEY (subtype, kind) REFERENCES route_subtype (code, kind),
  ADD CHECK (kind <> ALL (other_kinds) AND (kind <> 'river' OR other_kinds = '{}'));
ALTER TABLE change_route
  DROP CONSTRAINT change_route_kind_check,
  ADD CONSTRAINT change_route_kind_check CHECK (kind IN ('road', 'river', 'trade', 'military', 'exploration', 'migration', 'cultural')),
  ADD COLUMN subtype text,
  ADD COLUMN other_kinds text[] NOT NULL DEFAULT '{}'
    CHECK (other_kinds <@ ARRAY['trade', 'military', 'exploration', 'migration', 'cultural', 'road']),
  ADD FOREIGN KEY (subtype, kind) REFERENCES route_subtype (code, kind),
  ADD CHECK (kind <> ALL (other_kinds) AND (kind <> 'river' OR other_kinds = '{}'));

-- The legs of before were all approximate, and nobody had said where they went.
ALTER TABLE route_leg
  -- What it goes over.
  ADD COLUMN medium text NOT NULL DEFAULT 'land' CHECK (medium IN ('land', 'sea', 'river', 'rail')),
  ADD COLUMN certainty text NOT NULL DEFAULT 'approximate'
    CHECK (certainty IN ('known', 'approximate', 'supposed')),
  -- As its line is drawn, or the other way.
  ADD COLUMN direction text NOT NULL DEFAULT 'none'
    CHECK (direction IN ('forward', 'backward', 'both', 'none')),
  -- How thick it is: 1 the least, and 3 the most.
  ADD COLUMN importance smallint NOT NULL DEFAULT 2 CHECK (importance BETWEEN 1 AND 3);
ALTER TABLE change_route_leg
  ADD COLUMN medium text NOT NULL DEFAULT 'land' CHECK (medium IN ('land', 'sea', 'river', 'rail')),
  ADD COLUMN certainty text NOT NULL DEFAULT 'approximate'
    CHECK (certainty IN ('known', 'approximate', 'supposed')),
  ADD COLUMN direction text NOT NULL DEFAULT 'none'
    CHECK (direction IN ('forward', 'backward', 'both', 'none')),
  ADD COLUMN importance smallint NOT NULL DEFAULT 2 CHECK (importance BETWEEN 1 AND 3);
UPDATE route_leg SET medium = 'river'
FROM route_version v WHERE v.id = version_id AND v.kind = 'river';
UPDATE change_route_leg l SET medium = 'river'
FROM change_route r WHERE r.change_id = l.change_id AND r.kind = 'river';

CREATE OR REPLACE VIEW route AS
SELECT route_id AS id, v.id AS version_id, slug, v.kind, name_es, name_en, valid, description,
  resource, subtype, other_kinds, s.name AS subtype_name
FROM route_version v LEFT JOIN route_subtype s ON s.code = v.subtype
WHERE current AND holds;
