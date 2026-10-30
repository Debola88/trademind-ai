UPDATE signal_log
SET result = 'PENDING',
    result_r = NULL,
    resolved_at = NULL
WHERE resolved_at > signal_time + CASE entry_timeframe
  WHEN 'H4' THEN INTERVAL '8 hours'
  ELSE INTERVAL '2 hours'
END;

UPDATE signal_log
SET expires_at = signal_time + CASE entry_timeframe
  WHEN 'H4' THEN INTERVAL '8 hours'
  ELSE INTERVAL '2 hours'
END;
