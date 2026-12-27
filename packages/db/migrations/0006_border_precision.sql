-- The map tells apart the borders that match the ones of today from the approximate ones.
CREATE OR REPLACE VIEW map_territory AS
SELECT t.id, t.entity_id, realm.id AS realm_id, t.valid, t.geom, t.area_km2, t.composed,
  t.border_precision
FROM territory_version t
JOIN entity e ON e.id = t.entity_id AND e.status = 'published' AND e.kind <> 'group'
LEFT JOIN LATERAL (
  SELECT r.object_id AS id
  FROM entity_relation r
  JOIN territory_version o ON o.entity_id = r.object_id
    AND o.status = 'published' AND o.hypothesis = 'main' AND o.valid @> lower(t.valid)
  WHERE r.subject_id = t.entity_id AND r.type = 'part_of' AND r.valid @> lower(t.valid)
  ORDER BY o.area_km2 DESC, o.entity_id
  LIMIT 1
) realm ON true
WHERE t.status = 'published' AND t.hypothesis = 'main';
