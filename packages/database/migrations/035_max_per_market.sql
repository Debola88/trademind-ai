-- How many trades a broker-mode strategy may hold on one market at the same
-- time. 1 (the default) is how strategies are backtested; a higher number lets
-- repeat signals stack on the same market, still within max_open_positions.

ALTER TABLE execution_permissions
  ADD COLUMN IF NOT EXISTS max_per_market integer NOT NULL DEFAULT 1
    CHECK (max_per_market BETWEEN 1 AND 20);
