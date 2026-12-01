-- The newest candle the strategy runner has applied to an open broker order,
-- so rule exits, time stops and weekend closes are checked once per candle.
ALTER TABLE order_intents ADD COLUMN IF NOT EXISTS last_candle_time timestamptz;
