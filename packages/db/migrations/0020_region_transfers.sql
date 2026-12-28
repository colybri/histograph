-- When a region goes to another state, the panel prepares together the links that end, the new one
-- and the borders of the states. They are a batch, like the changes of a file, but nobody sent one.
ALTER TABLE change_batch
  DROP CONSTRAINT change_batch_format_check,
  ADD CONSTRAINT change_batch_format_check CHECK (format IN ('geojson', 'csv', 'transfer'));

-- The outline of an empire made of others, which the map does not fill. Only what the panel works
-- out from an outline is another one: what someone draws for an empire is its land.
ALTER TABLE change_territory ADD COLUMN composed boolean NOT NULL DEFAULT false;
