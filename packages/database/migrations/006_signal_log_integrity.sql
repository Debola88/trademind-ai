-- Signal log integrity: server-only origin, strategy versioning, and verified fills.
--
-- Before this migration a signal counted as traded at the middle of its entry
-- zone even if price never returned there, and signed-in browsers could submit
-- signals. Only server-generated rows are trusted from now on, and every
-- outcome requires a candle that actually traded through the entry zone.

ALTER TABLE signal_log
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'client',
  ADD COLUMN IF NOT EXISTS strategy_version text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS entry_min numeric(20, 10),
  ADD COLUMN IF NOT EXISTS entry_max numeric(20, 10),
  ADD COLUMN IF NOT EXISTS fill_status text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS filled_at timestamptz,
  ADD COLUMN IF NOT EXISTS fill_price numeric(20, 10);

-- Rows written by the hourly forward test were generated on the server.
UPDATE signal_log
SET origin = 'server'
WHERE setup ->> 'source' = 'hourly-forward-test';

-- Drop the original result checks (auto-named) so NOT_FILLED can be added.
DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'signal_log'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%result%'
  LOOP
    EXECUTE format('ALTER TABLE signal_log DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

-- Re-score server rows with the fill check; legacy rows only know the mid price,
-- so the zone collapses to that price (strictest possible fill rule).
UPDATE signal_log
SET result = 'PENDING',
    result_r = NULL,
    resolved_at = NULL,
    entry_min = COALESCE(entry_min, entry_price),
    entry_max = COALESCE(entry_max, entry_price)
WHERE origin = 'server';

ALTER TABLE signal_log
  ADD CONSTRAINT signal_log_origin_check
    CHECK (origin IN ('server', 'client')),
  ADD CONSTRAINT signal_log_result_values_check
    CHECK (result IN ('PENDING', 'TARGET_HIT', 'STOP_HIT', 'EXPIRED', 'NOT_FILLED')),
  ADD CONSTRAINT signal_log_fill_status_check
    CHECK (fill_status IN ('PENDING', 'FILLED', 'NOT_FILLED')),
  ADD CONSTRAINT signal_log_entry_zone_check
    CHECK (
      (entry_min IS NULL AND entry_max IS NULL)
      OR (entry_min > 0 AND entry_max >= entry_min)
    ),
  ADD CONSTRAINT signal_log_fill_check
    CHECK (
      (fill_status = 'FILLED' AND filled_at IS NOT NULL AND fill_price > 0)
      OR (fill_status <> 'FILLED' AND filled_at IS NULL AND fill_price IS NULL)
    ),
  ADD CONSTRAINT signal_log_result_r_check
    CHECK (
      (result = 'PENDING' AND result_r IS NULL AND resolved_at IS NULL)
      OR (result = 'NOT_FILLED' AND result_r IS NULL AND resolved_at IS NOT NULL)
      OR (result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED')
          AND result_r IS NOT NULL AND resolved_at IS NOT NULL)
    );

-- Legacy rows are reset above, so fill state starts clean for them as well.
UPDATE signal_log
SET fill_status = 'PENDING', filled_at = NULL, fill_price = NULL
WHERE result = 'PENDING';

CREATE INDEX IF NOT EXISTS signal_log_server_evidence_idx
  ON signal_log (strategy_version, rule_grade, result)
  WHERE origin = 'server';
