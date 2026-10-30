CREATE TABLE IF NOT EXISTS signal_log (
  signal_key text PRIMARY KEY,
  symbol text NOT NULL CHECK (symbol IN ('EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD')),
  direction text NOT NULL CHECK (direction IN ('BUY', 'SELL')),
  strategy_name text NOT NULL,
  entry_timeframe text NOT NULL CHECK (entry_timeframe IN ('H1', 'H4')),
  signal_time timestamptz NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  entry_price numeric(20, 10) NOT NULL CHECK (entry_price > 0),
  stop_price numeric(20, 10) NOT NULL CHECK (stop_price > 0),
  target_price numeric(20, 10) NOT NULL CHECK (target_price > 0),
  rule_score smallint NOT NULL CHECK (rule_score BETWEEN 0 AND 100),
  rule_grade text NOT NULL CHECK (rule_grade IN ('A', 'B', 'C', 'D')),
  setup jsonb NOT NULL,
  ai_verdict text,
  result text NOT NULL DEFAULT 'PENDING'
    CHECK (result IN ('PENDING', 'TARGET_HIT', 'STOP_HIT', 'EXPIRED')),
  result_r numeric(12, 6),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (direction = 'BUY' AND stop_price < entry_price AND target_price > entry_price)
    OR (direction = 'SELL' AND stop_price > entry_price AND target_price < entry_price)
  ),
  CHECK (
    (result = 'PENDING' AND result_r IS NULL AND resolved_at IS NULL)
    OR (result <> 'PENDING' AND result_r IS NOT NULL AND resolved_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS signal_log_pending_expiry_idx
  ON signal_log (expires_at)
  WHERE result = 'PENDING';

CREATE INDEX IF NOT EXISTS signal_log_evidence_idx
  ON signal_log (rule_grade, result, ai_verdict);
