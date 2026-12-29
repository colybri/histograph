-- What there is to watch or to read about what is on the map: videos, articles, monographs and 3D
-- reconstructions. They are not an entity, and they are edited like the routes: each change adds a
-- version, and the last one replaces the others whole. They cite no source, because each one is its
-- own. It has nothing to do with the `resource` of a route, which is what was taken along it.
CREATE TABLE resource_version (
  id uuid PRIMARY KEY,
  resource_id uuid NOT NULL,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('video', 'article', 'monograph', 'reconstruction')),
  -- As it was published, in its language.
  title text NOT NULL CHECK (title <> ''),
  url text CHECK (url <> ''),
  authors text CHECK (authors <> ''),
  -- When it was published.
  year smallint,
  -- ISO 639, such as "es".
  language text CHECK (language ~ '^[a-z]{2,3}$'),
  -- The channel of a video, the journal of an article, the publisher of a monograph or the
  -- institution of a reconstruction.
  publisher text CHECK (publisher <> ''),
  -- How long a video is.
  minutes smallint CHECK (minutes > 0),
  doi text CHECK (doi <> ''),
  isbn text CHECK (isbn <> ''),
  licence text CHECK (licence <> ''),
  -- Its place in its section. The ones without it go after the others.
  position smallint,
  -- The years that it is about. Null for all the ones of what it is about.
  about daterange CHECK (NOT isempty(about) AND NOT lower_inf(about) AND NOT upper_inf(about)),
  layer bigint NOT NULL,
  current boolean NOT NULL,
  -- False when it says that no card has it.
  holds boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX resource_version_current ON resource_version (resource_id) WHERE current;
CREATE UNIQUE INDEX resource_version_slug ON resource_version (slug) WHERE current;

-- The cards that have it.
CREATE TABLE resource_entity (
  version_id uuid NOT NULL REFERENCES resource_version ON DELETE CASCADE,
  position smallint NOT NULL,
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  PRIMARY KEY (version_id, position)
);
CREATE INDEX resource_entity_entity ON resource_entity (entity_id);

CREATE VIEW resource AS
SELECT resource_id AS id, id AS version_id, slug, kind, title, url, authors, year, language,
  publisher, minutes, doi, isbn, licence, position, about
FROM resource_version WHERE current AND holds;

-- The `entity_id` of the change is the resource that it replaces.
CREATE TABLE change_resource (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('video', 'article', 'monograph', 'reconstruction')),
  title text NOT NULL CHECK (title <> ''),
  url text CHECK (url <> ''),
  authors text CHECK (authors <> ''),
  year smallint,
  language text CHECK (language ~ '^[a-z]{2,3}$'),
  publisher text CHECK (publisher <> ''),
  minutes smallint CHECK (minutes > 0),
  doi text CHECK (doi <> ''),
  isbn text CHECK (isbn <> ''),
  licence text CHECK (licence <> ''),
  position smallint,
  about daterange CHECK (NOT isempty(about) AND NOT lower_inf(about) AND NOT upper_inf(about)),
  -- What the lists of changes say: the years that it is about or, without them, the ones of its cards.
  valid daterange NOT NULL,
  -- False to take it from the cards.
  holds boolean NOT NULL
);

CREATE TABLE change_resource_entity (
  change_id uuid NOT NULL REFERENCES change_resource ON DELETE CASCADE,
  position smallint NOT NULL,
  -- Without a foreign key, like the entity of the change.
  entity_id uuid NOT NULL,
  PRIMARY KEY (change_id, position)
);
