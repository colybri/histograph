-- What the card of a route says of it, in Spanish: what it was, and what was taken along it.
ALTER TABLE route_version
  ADD COLUMN description text CHECK (description <> ''),
  ADD COLUMN resource text CHECK (resource <> '');
ALTER TABLE change_route
  ADD COLUMN description text CHECK (description <> ''),
  ADD COLUMN resource text CHECK (resource <> '');

CREATE OR REPLACE VIEW route AS
SELECT route_id AS id, id AS version_id, slug, kind, name_es, name_en, valid, description, resource
FROM route_version WHERE current AND holds;
