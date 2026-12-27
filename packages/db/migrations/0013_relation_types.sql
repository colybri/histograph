-- Members can add types of relation, so their names live here and not in the code of the map.
ALTER TABLE relation_type
  -- In Spanish, before the name of the other entity: "Vasallo de".
  ADD COLUMN name text CHECK (name <> ''),
  -- The same from the other side: "Sus vasallos".
  ADD COLUMN inverse text CHECK (inverse <> ''),
  -- The same from both sides, such as an alliance.
  ADD COLUMN both_ways boolean NOT NULL DEFAULT false,
  -- Added by a member. The others mean something for the map, so nobody can take them away.
  ADD COLUMN custom boolean NOT NULL DEFAULT false;

UPDATE relation_type t SET name = v.name, inverse = v.inverse, both_ways = v.both_ways
FROM (VALUES
  ('part_of', 'Parte de', 'Formado por', false),
  ('belongs_to_group', 'Dentro del grupo', 'Reúne a', false),
  ('vassal_of', 'Vasallo de', 'Sus vasallos', false),
  ('nominal_vassal_of', 'Vasallo nominal de', 'Sus vasallos nominales', false),
  ('allied_with', 'Aliado de', 'Aliado de', true),
  ('personal_union_with', 'Unión personal con', 'Unión personal con', true),
  ('located_in', 'Pertenece a', 'Ciudades', false),
  ('capital_of', 'Capital de', 'Capital', false)
) AS v (code, name, inverse, both_ways)
WHERE t.code = v.code;

ALTER TABLE relation_type
  ALTER COLUMN name SET NOT NULL,
  ALTER COLUMN inverse SET NOT NULL,
  ADD CHECK (NOT both_ways OR (name = inverse AND subject_kind = object_kind));
