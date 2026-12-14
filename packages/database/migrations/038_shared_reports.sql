-- Verified, shareable test reports. A snapshot is written only by the server,
-- from a re-run of the author's test on CorraTrade's own servers, so the
-- numbers on the public page cannot have been typed in by the author. The page
-- is reached by an unguessable token and can be switched off at any time.

CREATE TABLE IF NOT EXISTS shared_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  run_id uuid REFERENCES tester_runs(id) ON DELETE SET NULL,
  strategy_name text NOT NULL CHECK (char_length(strategy_name) BETWEEN 1 AND 120),
  pairs text[] NOT NULL,
  test_days integer NOT NULL,
  -- Verified numbers, go-live checks and the equity curve, as the server produced them.
  snapshot jsonb NOT NULL,
  views integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS shared_reports_user_idx ON shared_reports (user_id, created_at DESC);
