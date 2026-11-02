-- A signal's expires_at is its entry window only. Filled trades now run until
-- their stop or target (with a 30-day safety cap) instead of being closed when
-- the entry window ends. Re-score server trades that were closed early as
-- EXPIRED under the old rule; stop, target and unfilled results are unchanged.
UPDATE signal_log
SET result = 'PENDING',
    result_r = NULL,
    resolved_at = NULL,
    fill_status = 'PENDING',
    filled_at = NULL,
    fill_price = NULL
WHERE origin = 'server'
  AND result = 'EXPIRED'
  AND resolved_at <= expires_at;
