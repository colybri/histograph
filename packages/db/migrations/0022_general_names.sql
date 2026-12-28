-- The name of a whole state, whatever it was called each year: "Francia", and not the one of its last
-- regime. The map keeps the one of each year. Null for what has none: then its last name counts.
ALTER TABLE entity
  ADD COLUMN general_name_es text CHECK (general_name_es <> ''),
  ADD COLUMN general_name_en text CHECK (general_name_en <> '');

-- Like a colour, it has no years: the last one of each language is the one of `entity`.
CREATE TABLE general_name_version (
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  layer bigint NOT NULL,
  name_es text,
  name_en text,
  change_id uuid NOT NULL REFERENCES change,
  PRIMARY KEY (entity_id, layer)
);

-- The years of a change of a general name are only to show them.
ALTER TABLE change_name ADD COLUMN is_general boolean NOT NULL DEFAULT false;

-- What an entity is called where there is no year. Nothing if it has no name in that language.
CREATE FUNCTION name_of(entity uuid, language text) RETURNS text LANGUAGE sql STABLE STRICT AS $$
  SELECT coalesce(
    (SELECT CASE $2 WHEN 'es' THEN general_name_es WHEN 'en' THEN general_name_en END
      FROM entity WHERE id = $1),
    (SELECT name FROM entity_name WHERE entity_id = $1 AND lang = $2 ORDER BY valid DESC LIMIT 1)
  )
$$;
