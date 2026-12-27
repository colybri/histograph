-- Search by name, without accents and with typos. The names are few thousand, so it needs no index.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
