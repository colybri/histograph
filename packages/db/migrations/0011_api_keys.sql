-- What programs from outside use to propose changes. They act for the member who created the key,
-- and stop working when that member loses their access.
CREATE TABLE api_key (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name <> ''),
  -- SHA-256. The key itself is only shown once, and it is random enough not to need a slow hash.
  hash text NOT NULL UNIQUE,
  member_id uuid NOT NULL REFERENCES member,
  -- What it sends reaches the map without a review.
  can_publish boolean NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE change
  ADD COLUMN api_key_id uuid REFERENCES api_key,
  -- Sending the same thing again does not duplicate it.
  ADD COLUMN idempotency_key text CHECK (idempotency_key <> ''),
  ADD CONSTRAINT change_sent_once UNIQUE (api_key_id, idempotency_key);
