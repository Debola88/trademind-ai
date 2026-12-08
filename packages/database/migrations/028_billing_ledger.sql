-- Money: what each subscription costs, every payment (paid, failed, refunded),
-- and a daily snapshot of the headline numbers so charts have history.
-- Must be applied before paid plans are switched on, or payments are not kept.

-- The price a subscription renews at, captured from the provider's webhooks.
ALTER TABLE billing_subscriptions
  ADD COLUMN IF NOT EXISTS price_amount bigint CHECK (price_amount IS NULL OR price_amount >= 0),
  ADD COLUMN IF NOT EXISTS currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  ADD COLUMN IF NOT EXISTS billing_interval text CHECK (billing_interval IS NULL OR billing_interval IN ('week', 'month', 'quarter', 'half_year', 'year'));

-- Every payment event, in the currency's smallest unit (cents, kobo). A
-- refund is its own row. Never edited; a repeat delivery is ignored.
CREATE TABLE IF NOT EXISTS billing_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('stripe', 'paystack')),
  provider_payment_id text NOT NULL,
  user_id uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  provider_subscription_id text,
  amount bigint NOT NULL CHECK (amount >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('paid', 'failed', 'refunded')),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_payment_id, status)
);
CREATE INDEX IF NOT EXISTS billing_payments_occurred_idx ON billing_payments (occurred_at DESC);
CREATE INDEX IF NOT EXISTS billing_payments_user_idx ON billing_payments (user_id, occurred_at DESC);

-- One row per day of the console's headline numbers (written by the daily job).
CREATE TABLE IF NOT EXISTS metrics_daily (
  day date PRIMARY KEY,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
