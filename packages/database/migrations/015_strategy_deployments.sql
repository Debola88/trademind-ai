-- A user's own strategy running live: generating signals, and optionally
-- paper trades, on the markets they chose. The strategy itself stays editable
-- (tester_strategies); a deployment always runs one fixed, unchangeable version
-- (tester_strategy_versions), so every signal and trade traces back to the
-- exact rules that produced it.

CREATE TABLE IF NOT EXISTS strategy_deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  strategy_id uuid REFERENCES tester_strategies(id) ON DELETE SET NULL,
  version_id uuid NOT NULL REFERENCES tester_strategy_versions(id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  instruments text[] NOT NULL CHECK (cardinality(instruments) BETWEEN 1 AND 4),
  -- 'broker' is added with broker connections.
  mode text NOT NULL CHECK (mode IN ('signals', 'paper')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'stopped')),
  paused_reason text,
  paper_starting_balance numeric(16, 2) NOT NULL DEFAULT 10000 CHECK (paper_starting_balance > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  stopped_at timestamptz,
  last_run_at timestamptz,
  CHECK ((status = 'stopped') = (stopped_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS strategy_deployments_user_idx
  ON strategy_deployments (user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS strategy_deployments_active_idx
  ON strategy_deployments (status) WHERE status = 'active';

-- Everything that happened to a deployment, never edited.
CREATE TABLE IF NOT EXISTS deployment_events (
  id bigserial PRIMARY KEY,
  deployment_id uuid NOT NULL REFERENCES strategy_deployments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'activated', 'paused', 'resumed', 'stopped', 'version_changed', 'instruments_changed',
    'mode_changed', 'auto_paused'
  )),
  from_version_id uuid REFERENCES tester_strategy_versions(id),
  to_version_id uuid REFERENCES tester_strategy_versions(id),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deployment_events_deployment_idx
  ON deployment_events (deployment_id, created_at DESC);

-- Signals produced by users' own strategies. Kept apart from signal_log, which
-- is the platform's own forward-test evidence and must only hold its signals.
CREATE TABLE IF NOT EXISTS strategy_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deployment_id uuid NOT NULL REFERENCES strategy_deployments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES tester_strategy_versions(id),
  symbol text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{2,8}(/[A-Z]{3})?$'),
  direction text NOT NULL CHECK (direction IN ('BUY', 'SELL')),
  entry_timeframe text NOT NULL CHECK (entry_timeframe IN ('M15', 'H1', 'H4')),
  -- Open time of the candle whose close produced the signal.
  signal_time timestamptz NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  entry_reference numeric(20, 10) NOT NULL CHECK (entry_reference > 0),
  stop_loss numeric(20, 10) NOT NULL CHECK (stop_loss > 0),
  take_profit numeric(20, 10) CHECK (take_profit IS NULL OR take_profit > 0),
  risk_reward numeric(10, 4),
  -- NEW: shown, not acted on (signals mode). FILLED: a paper trade opened.
  -- SKIPPED: the deployment could not act (reason says why).
  status text NOT NULL CHECK (status IN ('NEW', 'FILLED', 'SKIPPED')),
  status_reason text,
  paper_trade_id uuid,
  -- An optional AI explanation the user asked for; never used to trade.
  ai_review jsonb,
  -- A candle produces at most one signal per deployment and market, so a
  -- retried or overlapping run can never act twice.
  UNIQUE (deployment_id, symbol, signal_time)
);

CREATE INDEX IF NOT EXISTS strategy_signals_user_idx ON strategy_signals (user_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS strategy_signals_deployment_idx ON strategy_signals (deployment_id, generated_at DESC);

-- Paper trades opened by a deployment. The strategy runner manages these
-- (stops, targets, rule exits, time stops, weekend closes); manual and forward
-- test trades keep their existing handling.
ALTER TABLE paper_trades
  ADD COLUMN IF NOT EXISTS deployment_id uuid REFERENCES strategy_deployments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS signal_id uuid REFERENCES strategy_signals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS version_id uuid REFERENCES tester_strategy_versions(id),
  ADD COLUMN IF NOT EXISTS exit_reason text,
  ADD COLUMN IF NOT EXISTS financing_usd numeric(16, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_usd numeric(16, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS risk_usd numeric(16, 4);

-- Strategies may have no fixed target (they exit on rules or a time stop), so
-- the target becomes optional. The original check was unnamed; find it by its text.
ALTER TABLE paper_trades ALTER COLUMN target_price DROP NOT NULL;
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT con.conname
      FROM pg_constraint AS con
      JOIN pg_class AS rel ON rel.oid = con.conrelid
     WHERE rel.relname = 'paper_trades'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%target_price > entry_price%'
  LOOP
    EXECUTE format('ALTER TABLE paper_trades DROP CONSTRAINT %I', item.conname);
  END LOOP;
END $$;
ALTER TABLE paper_trades DROP CONSTRAINT IF EXISTS paper_trades_levels_valid;
ALTER TABLE paper_trades ADD CONSTRAINT paper_trades_levels_valid CHECK (
  (side = 'Long' AND stop_price < entry_price AND (target_price IS NULL OR target_price > entry_price))
  OR (side = 'Short' AND stop_price > entry_price AND (target_price IS NULL OR target_price < entry_price))
);

CREATE INDEX IF NOT EXISTS paper_trades_deployment_open_idx
  ON paper_trades (deployment_id) WHERE status = 'OPEN' AND deployment_id IS NOT NULL;
