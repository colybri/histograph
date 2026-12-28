-- A region is an entity with its own borders, such as a satrapy or a county. It stays the same one
-- when it goes from one state to another, and its links with them have their own years.
INSERT INTO relation_type (code, subject_kind, object_kind, name, inverse) VALUES
  ('region_part_of', 'region', 'polity', 'Parte del estado', 'Sus regiones'),
  ('region_vassal_of', 'region', 'polity', 'Región vasalla de', 'Sus regiones vasallas'),
  ('region_held_by', 'region', 'polity', 'Controlada de hecho por', 'Regiones que controla de hecho'),
  ('region_inside', 'region', 'region', 'Dentro de la región', 'Regiones que contiene'),
  ('gives_rise_to', 'region', 'polity', 'Da lugar a', 'Procede de la región');

-- Whether the new entity of a change of borders is a region, and not a state.
ALTER TABLE change
  ADD COLUMN new_region boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT new_region OR new_name_es IS NOT NULL);

-- The empires that a state was part of in some years, and nothing for the rest of them. With
-- several it is the largest one. STRICT keeps the database from unfolding it, which made it expect
-- thousands of rows from each state and compile the queries of the map for seconds.
CREATE FUNCTION realms_of(state uuid, years daterange)
RETURNS TABLE (valid daterange, realm_id uuid) LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH member AS MATERIALIZED (
    SELECT o.entity_id AS realm, o.area_km2, r.shown * o.shown AS periods
    FROM entity_relation r
    JOIN territory_version o ON o.entity_id = r.object_id
      AND o.status = 'published' AND o.hypothesis = 'main' AND o.shown && years
    WHERE r.subject_id = state AND r.type = 'part_of' AND r.holds AND r.shown && o.shown
  ), bound AS (
    SELECT lower(years) AS day
    UNION
    SELECT unnest(ARRAY[lower(period), upper(period)]) FROM member, LATERAL unnest(periods) AS period
  ), slice AS (
    SELECT day, daterange(day, lead(day, 1, upper(years)) OVER (ORDER BY day)) AS period
    FROM bound WHERE years @> day
  )
  SELECT unnest(range_agg(period)), realm
  FROM (
    SELECT period, (
      SELECT realm FROM member WHERE periods @> day ORDER BY area_km2 DESC, realm LIMIT 1
    ) AS realm
    FROM slice
  ) AS sliced
  GROUP BY realm
$$;

-- What `map_territory` was until now, without the regions. The same borders go once for each empire
-- that the state was part of while it kept them.
CREATE VIEW state_territory AS
SELECT t.id, t.entity_id, member.realm_id, member.valid, t.geom, t.area_km2, t.composed,
  t.border_precision
FROM territory_version t
JOIN entity e ON e.id = t.entity_id AND e.status = 'published' AND e.kind NOT IN ('group', 'region')
CROSS JOIN LATERAL unnest(t.shown) AS period
CROSS JOIN LATERAL realms_of(t.entity_id, period) AS member
WHERE t.status = 'published' AND t.hypothesis = 'main';

-- The state that has a region on a day: whoever holds it in fact or, if nobody else does, the one
-- that it is part or vassal of. Without a link of its own it follows the region that it is inside of.
CREATE FUNCTION holder_of(region uuid, day date) RETURNS uuid LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up (id, depth) AS (
    SELECT region, 0
    UNION
    SELECT r.object_id, depth + 1 FROM up JOIN entity_relation r ON r.subject_id = up.id
    WHERE r.type = 'region_inside' AND r.holds AND r.shown @> day AND depth < 10
  )
  SELECT r.object_id FROM up JOIN entity_relation r ON r.subject_id = up.id
  JOIN unnest(ARRAY['region_held_by', 'region_part_of', 'region_vassal_of'])
    WITH ORDINALITY AS link (type, place) USING (type)
  WHERE r.holds AND r.shown @> day
  ORDER BY depth, place, r.layer DESC, r.object_id LIMIT 1
$$;

-- The states that a region has had in some years, and the empire that each one was part of.
CREATE FUNCTION holders_of(region uuid, years daterange)
RETURNS TABLE (valid daterange, holder_id uuid, realm_id uuid) LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH RECURSIVE up (id, depth) AS (
    SELECT region, 0
    UNION
    SELECT r.object_id, depth + 1 FROM up JOIN entity_relation r ON r.subject_id = up.id
    WHERE r.type = 'region_inside' AND depth < 10
  ), link AS (
    SELECT DISTINCT r.object_id, period FROM up JOIN entity_relation r ON r.subject_id = up.id
    CROSS JOIN LATERAL unnest(r.shown) AS period
    WHERE r.type IN ('region_inside', 'region_held_by', 'region_part_of', 'region_vassal_of')
      AND r.holds AND period && years
  ), bound AS (
    SELECT lower(years) AS day
    UNION SELECT unnest(ARRAY[lower(period), upper(period)]) FROM link
    UNION SELECT unnest(ARRAY[lower(s.valid), upper(s.valid)])
    FROM state_territory s JOIN link ON s.entity_id = link.object_id AND s.valid && years
  ), slice AS (
    SELECT daterange(day, lead(day, 1, upper(years)) OVER (ORDER BY day)) AS period, day
    FROM bound WHERE years @> day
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

-- `painted_as` is the state whose colour a territory takes: its own, or the one of the holder of
-- the region. The borders of a region go once for each holder that it had while it kept them.
CREATE OR REPLACE VIEW map_territory AS
SELECT id, entity_id, realm_id, valid, geom, area_km2, composed, border_precision,
  entity_id AS painted_as
FROM state_territory
UNION ALL
SELECT t.id, t.entity_id, held.realm_id, held.valid, t.geom, t.area_km2, t.composed,
  t.border_precision, coalesce(held.holder_id, t.entity_id)
FROM territory_version t
JOIN entity e ON e.id = t.entity_id AND e.status = 'published' AND e.kind = 'region'
CROSS JOIN LATERAL unnest(t.shown) AS period
CROSS JOIN LATERAL holders_of(t.entity_id, period) AS held
WHERE t.status = 'published' AND t.hypothesis = 'main';
