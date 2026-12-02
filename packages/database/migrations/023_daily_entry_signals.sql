-- Strategies may now enter on daily candles, so their signals can be D1.
ALTER TABLE strategy_signals DROP CONSTRAINT IF EXISTS strategy_signals_entry_timeframe_check;
ALTER TABLE strategy_signals
  ADD CONSTRAINT strategy_signals_entry_timeframe_check CHECK (entry_timeframe IN ('M15', 'H1', 'H4', 'D1'));
