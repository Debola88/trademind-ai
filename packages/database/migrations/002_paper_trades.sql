CREATE TABLE IF NOT EXISTS paper_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  symbol text NOT NULL CHECK (symbol IN ('EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD')),
  side text NOT NULL CHECK (side IN ('Long', 'Short')),
  size_lots numeric(12, 4) NOT NULL CHECK (size_lots > 0),
  entry_price numeric(16, 8) NOT NULL CHECK (entry_price > 0),
  stop_price numeric(16, 8) NOT NULL CHECK (stop_price > 0),
  target_price numeric(16, 8) NOT NULL CHECK (target_price > 0),
  current_price numeric(16, 8) NOT NULL CHECK (current_price > 0),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  close_price numeric(16, 8),
  pnl_usd numeric(16, 4) NOT NULL DEFAULT 0,
  journal text NOT NULL DEFAULT '',
  last_candle_time timestamptz,
  CHECK (
    (side = 'Long' AND stop_price < entry_price AND target_price > entry_price)
    OR (side = 'Short' AND stop_price > entry_price AND target_price < entry_price)
  )
);

CREATE INDEX IF NOT EXISTS paper_trades_session_opened_idx
  ON paper_trades (session_id, opened_at DESC);
