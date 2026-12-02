-- The latest check of each market a running strategy watches: what the newest
-- closed candle showed (a setup, or the reason there was none, with each entry
-- rule and whether it held). One row per strategy and market, replaced on
-- every run; it is what Technical Signals shows for a user's strategy.

CREATE TABLE IF NOT EXISTS strategy_market_checks (
  deployment_id uuid NOT NULL REFERENCES strategy_deployments (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  candle_time timestamptz,
  direction text CHECK (direction IS NULL OR direction IN ('BUY', 'SELL')),
  entry_price numeric,
  stop_price numeric,
  target_price numeric,
  blocked_by text,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (deployment_id, symbol)
);
