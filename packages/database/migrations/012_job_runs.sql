-- History of background job runs (strategy runner, order reconciliation,
-- email sending, ...). Used to see what ran, how long it took and why it failed.
CREATE TABLE IF NOT EXISTS job_runs (
  id bigserial PRIMARY KEY,
  job text NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'skipped')),
  trigger text NOT NULL DEFAULT 'cron',
  summary jsonb,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS job_runs_job_idx ON job_runs (job, started_at DESC);
