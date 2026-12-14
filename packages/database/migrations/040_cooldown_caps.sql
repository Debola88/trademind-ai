-- A cool-down after a run of losses, across all strategies on a broker account:
-- after `cooldown_losses` losing trades in a row, no new trades for `cooldown_hours`.

ALTER TABLE account_risk_caps
  ADD COLUMN IF NOT EXISTS cooldown_losses integer CHECK (cooldown_losses IS NULL OR (cooldown_losses BETWEEN 2 AND 10)),
  ADD COLUMN IF NOT EXISTS cooldown_hours integer CHECK (cooldown_hours IS NULL OR (cooldown_hours BETWEEN 1 AND 72));
