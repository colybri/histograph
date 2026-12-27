-- Runs once, when the database volume is created. The image already adds PostGIS.
CREATE EXTENSION IF NOT EXISTS btree_gist;
