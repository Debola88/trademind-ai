-- Broker connections and real order execution.
--
-- A user connects a broker account (practice or live). A deployment in
-- "broker" mode turns each fresh signal into an order intent: either waiting
-- for the user's approval or placed automatically, always within the limits
-- in execution_permissions and always with the strategy's stop attached.

CREATE TABLE IF NOT EXISTS broker_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  broker text NOT NULL CHECK (broker IN ('oanda', 'metaapi', 'ctrader', 'ig', 'capital')),
  environment text NOT NULL CHECK (environment IN ('practice', 'live')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  account_id text NOT NULL,
  account_currency text NOT NULL CHECK (account_currency ~ '^[A-Z]{3}$'),
  -- API tokens or passwords, encrypted with APP_ENCRYPTION_KEY (apps/api/src/lib/crypto.ts).
  encrypted_credentials text NOT NULL,
  -- Registry symbol -> the broker's own symbol, resolved when connecting and editable.
  symbol_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'error', 'disconnected')),
  last_verified_at timestamptz,
  last_error text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, broker, environment, account_id)
);

CREATE INDEX IF NOT EXISTS broker_connections_user_idx ON broker_connections (user_id, status);

-- Deployments can now trade through a connection.
ALTER TABLE strategy_deployments ADD COLUMN IF NOT EXISTS broker_connection_id uuid REFERENCES broker_connections(id) ON DELETE SET NULL;
ALTER TABLE strategy_deployments DROP CONSTRAINT IF EXISTS strategy_deployments_mode_check;
ALTER TABLE strategy_deployments ADD CONSTRAINT strategy_deployments_mode_check CHECK (mode IN ('signals', 'paper', 'broker'));
ALTER TABLE strategy_deployments DROP CONSTRAINT IF EXISTS strategy_deployments_broker_needs_connection;
ALTER TABLE strategy_deployments ADD CONSTRAINT strategy_deployments_broker_needs_connection
  CHECK (mode <> 'broker' OR broker_connection_id IS NOT NULL OR status = 'stopped');

-- How a broker-mode deployment may trade.
CREATE TABLE IF NOT EXISTS execution_permissions (
  deployment_id uuid PRIMARY KEY REFERENCES strategy_deployments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  approval text NOT NULL DEFAULT 'approve_each' CHECK (approval IN ('approve_each', 'auto')),
  max_risk_percent numeric(5, 2) NOT NULL DEFAULT 1 CHECK (max_risk_percent > 0 AND max_risk_percent <= 5),
  max_daily_loss_percent numeric(5, 2) NOT NULL DEFAULT 3 CHECK (max_daily_loss_percent > 0 AND max_daily_loss_percent <= 20),
  max_open_positions integer NOT NULL DEFAULT 2 CHECK (max_open_positions BETWEEN 1 AND 20),
  max_leverage numeric(6, 2) NOT NULL DEFAULT 10 CHECK (max_leverage >= 1 AND max_leverage <= 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per signal that a broker-mode deployment acts on: the whole life
-- of the order, from approval to close.
CREATE TABLE IF NOT EXISTS order_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  deployment_id uuid REFERENCES strategy_deployments(id) ON DELETE SET NULL,
  connection_id uuid REFERENCES broker_connections(id) ON DELETE SET NULL,
  -- A signal is acted on at most once.
  signal_id uuid UNIQUE REFERENCES strategy_signals(id) ON DELETE SET NULL,
  version_id uuid REFERENCES tester_strategy_versions(id),
  symbol text NOT NULL,
  broker_symbol text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('BUY', 'SELL')),
  units numeric(20, 6) NOT NULL CHECK (units > 0),
  planned_entry numeric(20, 10) NOT NULL,
  stop_loss numeric(20, 10) NOT NULL,
  take_profit numeric(20, 10),
  risk_amount numeric(16, 2) NOT NULL,
  account_currency text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending_approval', 'approved', 'submitted', 'open', 'closed', 'rejected', 'expired', 'failed', 'cancelled')),
  expires_at timestamptz,
  broker_order_id text,
  broker_position_id text,
  fill_price numeric(20, 10),
  filled_units numeric(20, 6),
  close_price numeric(20, 10),
  realized_pnl numeric(16, 2),
  exit_reason text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  filled_at timestamptz,
  closed_at timestamptz
);

CREATE INDEX IF NOT EXISTS order_intents_user_state_idx ON order_intents (user_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS order_intents_open_idx ON order_intents (connection_id) WHERE state IN ('submitted', 'open');
CREATE INDEX IF NOT EXISTS order_intents_pending_idx ON order_intents (expires_at) WHERE state = 'pending_approval';

-- Every state change and every call to a broker, never edited.
CREATE TABLE IF NOT EXISTS execution_audit_log (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  intent_id uuid REFERENCES order_intents(id) ON DELETE SET NULL,
  connection_id uuid REFERENCES broker_connections(id) ON DELETE SET NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS execution_audit_log_user_idx ON execution_audit_log (user_id, created_at DESC);

-- The kill switch: while set, no order is placed for this user.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS trading_halted_at timestamptz;
