-- Some states came from the sources as several, one for each stage of their history. When they are
-- merged, one of them takes the years of the others. The others keep all that they had, out of the
-- map, so that undoing it is only a matter of showing them again.
ALTER TABLE entity
  DROP CONSTRAINT entity_status_check,
  ADD CONSTRAINT entity_status_check CHECK (status IN ('draft', 'review', 'published', 'merged')),
  -- The one that has its years now.
  ADD COLUMN merged_into uuid REFERENCES entity,
  ADD CHECK ((status = 'merged') = (merged_into IS NOT NULL)),
  ADD CHECK (merged_into <> id);

-- Where an entity is on the map: itself or, if it was merged, the last one that took it.
CREATE FUNCTION current_entity(entity uuid) RETURNS uuid LANGUAGE sql STABLE STRICT AS $$
  WITH RECURSIVE step (id, merged_into) AS (
    SELECT id, merged_into FROM entity WHERE id = $1
    UNION
    SELECT e.id, e.merged_into FROM step JOIN entity e ON e.id = step.merged_into
  )
  SELECT id FROM step WHERE merged_into IS NULL
$$;

-- `entity_id` of the change is the one that leaves the map.
CREATE TABLE change_merge (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  -- The years that it had on the map when it was saved, only to show them.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  into_id uuid NOT NULL
);

-- The merges of a state and its stages are prepared together, like a transfer.
ALTER TABLE change_batch
  DROP CONSTRAINT change_batch_format_check,
  ADD CONSTRAINT change_batch_format_check
    CHECK (format IN ('geojson', 'csv', 'transfer', 'merge'));

-- The links with an entity that was merged are still there, and the one that took it has a copy.
-- So from now on these three only follow the ones that are on the map.
CREATE OR REPLACE FUNCTION realms_of(state uuid, years daterange)
RETURNS TABLE (valid daterange, realm_id uuid) LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH member AS MATERIALIZED (
    SELECT o.entity_id AS realm, o.area_km2, r.shown * o.shown AS periods
    FROM entity_relation r
    JOIN entity realm ON realm.id = r.object_id AND realm.status = 'published'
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

CREATE OR REPLACE FUNCTION above(region uuid) RETURNS TABLE (id uuid, depth int, years datemultirange)
LANGUAGE sql STABLE STRICT ROWS 1 AS $$
  WITH RECURSIVE up (id, depth, years) AS (
    SELECT region, 0, '{(,)}'::datemultirange
    UNION
    SELECT r.object_id, up.depth + 1, up.years * r.shown
    FROM up JOIN entity_relation r ON r.subject_id = up.id
    JOIN entity o ON o.id = r.object_id AND o.kind = 'region' AND o.status = 'published'
    WHERE r.type IN ('region_inside', 'region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of')
      AND r.holds AND up.years && r.shown AND up.depth < 10
  )
  SELECT id, depth, years FROM up
$$;

CREATE OR REPLACE FUNCTION holder_of(region uuid, day date) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT r.object_id FROM above(region) up JOIN entity_relation r ON r.subject_id = up.id
  JOIN entity o ON o.id = r.object_id AND o.kind = 'polity' AND o.status = 'published'
  JOIN unnest(ARRAY['region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of'])
    WITH ORDINALITY AS link (type, place) USING (type)
  WHERE up.years @> day AND r.holds AND r.shown @> day
  ORDER BY up.depth, place, r.layer DESC, r.object_id LIMIT 1
$$;
