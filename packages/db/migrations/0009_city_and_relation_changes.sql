-- The cities and the relations that members propose, next to the borders. Each change has a row in
-- only one of the three tables. In a relation, the entity of the change is the subject.

-- The city was there in those years. It replaces the place and the years that it has on the map.
CREATE TABLE change_city (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  location geometry(Point, 4326) NOT NULL,
  since text NOT NULL CHECK (since IN ('founded', 'recorded', 'occupied', 'person', 'capital'))
);

CREATE TABLE change_relation (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  type text NOT NULL REFERENCES relation_type,
  -- Without a foreign key, like the entity of the change.
  object_id uuid NOT NULL,
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- False to take from the map, in those years, a relation that did not exist.
  holds boolean NOT NULL
);
