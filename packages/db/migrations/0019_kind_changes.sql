-- A state that is part or vassal of another says the same as a region, so both use the same types.
-- Then a state that turns out to be a region keeps its links as they are.
ALTER TABLE relation_type
  -- Whether a region can also be its subject, instead of a state.
  ADD COLUMN regions boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT regions OR subject_kind = 'polity');
-- A state can also give rise to another.
UPDATE relation_type SET subject_kind = 'polity', inverse = 'Procede de'
WHERE code = 'gives_rise_to';
UPDATE relation_type SET regions = true
WHERE code IN ('part_of', 'vassal_of', 'nominal_vassal_of', 'gives_rise_to');
UPDATE entity_relation SET type = replace(type, 'region_', '')
WHERE type IN ('region_part_of', 'region_vassal_of');
UPDATE change_relation SET type = replace(type, 'region_', '')
WHERE type IN ('region_part_of', 'region_vassal_of');
DELETE FROM relation_type WHERE code IN ('region_part_of', 'region_vassal_of');

-- Whether an entity is a state or a region has no years: the last change is the one that counts,
-- and it is in `entity`. Here are all of them, with the one from before the first in layer 0.
CREATE TABLE kind_version (
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  layer bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('polity', 'region')),
  change_id uuid REFERENCES change,
  PRIMARY KEY (entity_id, layer)
);
CREATE TABLE change_kind (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  -- The years that it had on the map when it was saved, only to show them.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  kind text NOT NULL CHECK (kind IN ('polity', 'region'))
);

-- The regions that a region depends on, however far, with how far they are. The first one is itself.
CREATE FUNCTION above(region uuid) RETURNS TABLE (id uuid, depth int, years datemultirange)
LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH RECURSIVE up (id, depth, years) AS (
    SELECT region, 0, '{(,)}'::datemultirange
    UNION
    SELECT r.object_id, up.depth + 1, up.years * r.shown
    FROM up JOIN entity_relation r ON r.subject_id = up.id
    JOIN entity o ON o.id = r.object_id AND o.kind = 'region'
    WHERE r.type IN ('region_inside', 'region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of')
      AND r.holds AND up.years && r.shown AND up.depth < 10
  )
  SELECT id, depth, years FROM up
$$;

-- The state that has a region on a day: whoever holds it in fact or, if nobody else does, the one
-- that it is part or vassal of. Without a state of its own it follows the region that it depends on.
CREATE OR REPLACE FUNCTION holder_of(region uuid, day date) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT r.object_id FROM above(region) up JOIN entity_relation r ON r.subject_id = up.id
  JOIN entity o ON o.id = r.object_id AND o.kind = 'polity'
  JOIN unnest(ARRAY['region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of'])
    WITH ORDINALITY AS link (type, place) USING (type)
  WHERE up.years @> day AND r.holds AND r.shown @> day
  ORDER BY up.depth, place, r.layer DESC, r.object_id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION holders_of(region uuid, years daterange)
RETURNS TABLE (valid daterange, holder_id uuid, realm_id uuid) LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH link AS (
    SELECT DISTINCT r.object_id, period FROM above(region) up
    JOIN entity_relation r ON r.subject_id = up.id
    CROSS JOIN LATERAL unnest(r.shown) AS period
    WHERE r.type IN ('region_inside', 'region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of')
      AND r.holds AND period && holders_of.years
  ), bound AS (
    SELECT lower(holders_of.years) AS day
    UNION SELECT unnest(ARRAY[lower(period), upper(period)]) FROM link
    UNION SELECT unnest(ARRAY[lower(s.valid), upper(s.valid)])
    FROM state_territory s JOIN link ON s.entity_id = link.object_id AND s.valid && holders_of.years
  ), slice AS (
    SELECT daterange(day, lead(day, 1, upper(holders_of.years)) OVER (ORDER BY day)) AS period, day
    FROM bound WHERE holders_of.years @> day
  ), held AS (
    SELECT period, day, holder_of(region, day) AS holder FROM slice
  ), painted AS (
    SELECT period, holder, (
      SELECT s.realm_id FROM state_territory s WHERE s.entity_id = holder AND s.valid @> day LIMIT 1
    ) AS realm
    FROM held
  )
  SELECT unnest(range_agg(period)), holder, realm FROM painted GROUP BY holder, realm
$$;
