-- Markets beyond the original four FX pairs (CFDs on indices, commodities,
-- stocks and crypto). The list of markets now lives in code
-- (packages/shared/src/instruments/registry.mjs); the database only checks
-- that a symbol is well formed, so adding a market needs no migration.

ALTER TABLE market_candles DROP CONSTRAINT IF EXISTS market_candles_supported_market;
ALTER TABLE market_candles ADD CONSTRAINT market_candles_supported_market CHECK (
  symbol ~ '^[A-Z0-9]{2,8}(/[A-Z]{3})?$' AND
  timeframe IN ('15min', '1h', '4h', '1day')
);

-- paper_trades and signal_log were created with unnamed "symbol IN (...)"
-- checks, so find them by definition rather than by a guessed name.
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT con.conname, rel.relname
      FROM pg_constraint AS con
      JOIN pg_class AS rel ON rel.oid = con.conrelid
     WHERE rel.relname IN ('paper_trades', 'signal_log')
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%symbol%EUR/USD%'
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', item.relname, item.conname);
  END LOOP;
END $$;

ALTER TABLE paper_trades DROP CONSTRAINT IF EXISTS paper_trades_symbol_format;
ALTER TABLE paper_trades ADD CONSTRAINT paper_trades_symbol_format
  CHECK (symbol ~ '^[A-Z0-9]{2,8}(/[A-Z]{3})?$');

ALTER TABLE signal_log DROP CONSTRAINT IF EXISTS signal_log_symbol_format;
ALTER TABLE signal_log ADD CONSTRAINT signal_log_symbol_format
  CHECK (symbol ~ '^[A-Z0-9]{2,8}(/[A-Z]{3})?$');

-- Country of residence (ISO 3166-1 alpha-2). Some products, such as CFDs,
-- are not offered in every country.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS country text
  CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');

-- Every consent a user gives or withdraws, never updated or deleted while the
-- account exists, so we can always show what was agreed, when and to which
-- version. The current state of a consent is its latest row.
CREATE TABLE IF NOT EXISTS consent_records (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'terms', 'privacy', 'product_updates', 'marketing', 'trade_alerts',
    'community_digest', 'live_trading', 'cfd_risk', 'behaviour_analytics'
  )),
  version text NOT NULL,
  granted boolean NOT NULL,
  source text NOT NULL,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS consent_records_latest_idx
  ON consent_records (user_id, kind, created_at DESC, id DESC);
