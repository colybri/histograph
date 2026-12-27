-- Files with many changes. Either all of them are saved or none is, so a file can be corrected and
-- sent again without leaving copies of its good rows.
CREATE TABLE change_batch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name <> ''),
  format text NOT NULL CHECK (format IN ('geojson', 'csv')),
  -- Only until it has been read.
  content bytea,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'failed')),
  -- A list of {row, column, problem, message}.
  errors jsonb NOT NULL DEFAULT '[]',
  member_id uuid NOT NULL REFERENCES member,
  api_key_id uuid REFERENCES api_key,
  idempotency_key text CHECK (idempotency_key <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT change_batch_sent_once UNIQUE (api_key_id, idempotency_key),
  CHECK ((content IS NOT NULL) = (status = 'waiting'))
);
CREATE INDEX change_batch_waiting ON change_batch (created_at) WHERE status = 'waiting';

ALTER TABLE change
  ADD COLUMN batch_id uuid REFERENCES change_batch,
  -- The row of the file, or the feature, counting from 1.
  ADD COLUMN batch_row integer;
CREATE INDEX change_batch_id ON change (batch_id, batch_row) WHERE batch_id IS NOT NULL;
