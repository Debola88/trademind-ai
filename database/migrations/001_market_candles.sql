CREATE TABLE IF NOT EXISTS market_candles (
  symbol text NOT NULL,
  timeframe text NOT NULL,
  candle_time timestamptz NOT NULL,
  open numeric(20, 10) NOT NULL,
  high numeric(20, 10) NOT NULL,
  low numeric(20, 10) NOT NULL,
  close numeric(20, 10) NOT NULL,
  source text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT market_candles_valid_ohlc CHECK (
    open > 0 AND high > 0 AND low > 0 AND close > 0 AND
    high >= GREATEST(open, close, low) AND
    low <= LEAST(open, close, high)
  ),
  CONSTRAINT market_candles_supported_market CHECK (
    symbol IN ('EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD') AND
    timeframe IN ('15min', '1h', '4h', '1day')
  ),
  CONSTRAINT market_candles_symbol_timeframe_time_key
    PRIMARY KEY (symbol, timeframe, candle_time)
);

CREATE INDEX IF NOT EXISTS market_candles_time_lookup
  ON market_candles (symbol, timeframe, candle_time DESC);

CREATE TABLE IF NOT EXISTS market_candle_syncs (
  symbol text NOT NULL,
  timeframe text NOT NULL,
  latest_candle_time timestamptz NOT NULL,
  candles_stored bigint NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  CONSTRAINT market_candle_syncs_symbol_timeframe_key
    PRIMARY KEY (symbol, timeframe)
);
