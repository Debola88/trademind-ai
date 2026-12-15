-- A sealed, hash-chained record of what each deployment did. Every entry carries the
-- hash of the one before it, so changing or removing an old entry breaks every hash
-- after it. Entries are sealed within minutes of the event, by a job, from the
-- tables the strategy runner and broker code already write.

CREATE TABLE IF NOT EXISTS track_record_entries (
  id bigserial PRIMARY KEY,
  deployment_id uuid NOT NULL REFERENCES strategy_deployments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  seq integer NOT NULL CHECK (seq >= 1),
  kind text NOT NULL,
  -- What this entry is about ('signal:<id>', 'order_closed:<id>'): an event is sealed once.
  source_key text NOT NULL,
  payload jsonb NOT NULL,
  recorded_at timestamptz NOT NULL,
  prev_hash text NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  entry_hash text NOT NULL CHECK (entry_hash ~ '^[0-9a-f]{64}$'),
  UNIQUE (deployment_id, seq),
  UNIQUE (deployment_id, source_key)
);

CREATE INDEX IF NOT EXISTS track_record_entries_user_idx ON track_record_entries (user_id, deployment_id);

-- Entries are never edited. (Deleting happens only when a deployment or account is deleted.)
CREATE OR REPLACE FUNCTION track_record_no_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'track_record_entries rows are never edited';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS track_record_no_update ON track_record_entries;
CREATE TRIGGER track_record_no_update BEFORE UPDATE ON track_record_entries
  FOR EACH ROW EXECUTE FUNCTION track_record_no_update();
