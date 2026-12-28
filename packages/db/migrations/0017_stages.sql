-- The stages in the history of a state: a name with its years, which can have others inside. They
-- have no borders of their own. All the ones of a state are edited together, so that they always
-- fit with each other. See docs/architecture/domain-model.md.

CREATE TABLE stage_version (
  id uuid PRIMARY KEY,
  entity_id uuid NOT NULL REFERENCES entity ON DELETE CASCADE,
  layer bigint NOT NULL,
  current boolean NOT NULL,
  change_id uuid NOT NULL REFERENCES change
);
CREATE UNIQUE INDEX stage_version_current ON stage_version (entity_id) WHERE current;

CREATE TABLE stage (
  version_id uuid NOT NULL REFERENCES stage_version ON DELETE CASCADE,
  position smallint NOT NULL,
  -- The position of the one that it is inside of.
  parent smallint,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text NOT NULL CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  -- Of the change that added it, which can be earlier than the one of the version.
  source_id uuid NOT NULL REFERENCES source,
  locator text NOT NULL,
  PRIMARY KEY (version_id, position),
  FOREIGN KEY (version_id, parent) REFERENCES stage ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX stage_source ON stage (source_id);

CREATE TABLE change_stages (
  change_id uuid PRIMARY KEY REFERENCES change ON DELETE CASCADE,
  -- From the first one to the last or, without any, the years of the state. Only to show them.
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid))
);
CREATE TABLE change_stage (
  change_id uuid NOT NULL REFERENCES change_stages ON DELETE CASCADE,
  position smallint NOT NULL,
  parent smallint,
  name_es text NOT NULL CHECK (name_es <> ''),
  name_en text NOT NULL CHECK (name_en <> ''),
  valid daterange NOT NULL CHECK (NOT isempty(valid) AND NOT lower_inf(valid) AND NOT upper_inf(valid)),
  PRIMARY KEY (change_id, position),
  FOREIGN KEY (change_id, parent) REFERENCES change_stage ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
