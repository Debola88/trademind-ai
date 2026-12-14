-- Limits across all of a person's strategies on one broker account (percent of
-- that account's balance), on top of each strategy's own limits. Empty means no cap.

CREATE TABLE IF NOT EXISTS account_risk_caps (
  user_id uuid PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  max_daily_loss_percent numeric(5, 2) CHECK (max_daily_loss_percent IS NULL OR (max_daily_loss_percent >= 0.1 AND max_daily_loss_percent <= 50)),
  max_open_risk_percent numeric(5, 2) CHECK (max_open_risk_percent IS NULL OR (max_open_risk_percent >= 0.1 AND max_open_risk_percent <= 50)),
  updated_at timestamptz NOT NULL DEFAULT now()
);
