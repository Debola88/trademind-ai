-- Strategy tester: saved strategies, immutable tested versions, and test runs.

-- A user's saved strategies. The definition is the editable working copy.
CREATE TABLE IF NOT EXISTS tester_strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tester_strategies_user_idx
  ON tester_strategies (user_id, updated_at DESC);

-- Every distinct set of rules a user has tested, never edited afterwards, so a
-- past result can always be traced to the exact rules that produced it.
-- strategy_id is only a convenience link; deleting a saved strategy keeps its
-- tested versions and their runs.
CREATE TABLE IF NOT EXISTS tester_strategy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  strategy_id uuid REFERENCES tester_strategies(id) ON DELETE SET NULL,
  definition jsonb NOT NULL,
  definition_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, definition_hash)
);

-- One row per test. A run is registered (status 'started') before any candle
-- data is served, which is how monthly test limits are enforced. The browser
-- computes the result and submits it, so reports are stored as reported by
-- the user's browser and are not independently verified.
CREATE TABLE IF NOT EXISTS tester_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES tester_strategy_versions(id) ON DELETE CASCADE,
  pairs text[] NOT NULL CHECK (cardinality(pairs) BETWEEN 1 AND 4),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'started'
    CHECK (status IN ('started', 'completed', 'failed')),
  report jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (status = 'completed' AND report IS NOT NULL AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND report IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS tester_runs_user_idx
  ON tester_runs (user_id, created_at DESC);
