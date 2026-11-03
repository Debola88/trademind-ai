-- Billing: subscriptions from Stripe and Paystack, and a log of the webhook
-- events already processed (so a repeated delivery changes nothing).
--
-- A user's effective plan is Pro when auth_users.plan is 'pro' (granted by the
-- owner) OR they hold an entitled subscription here. The subscription never
-- rewrites auth_users.plan, so ending a subscription cannot downgrade an
-- account that was upgraded by hand.

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('stripe', 'paystack')),
  provider_customer_id text,
  provider_subscription_id text NOT NULL,
  plan text NOT NULL DEFAULT 'pro' CHECK (plan IN ('pro')),
  -- Normalised across providers; the provider's own status names are mapped in code.
  status text NOT NULL
    CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'incomplete', 'expired')),
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  -- Provider-specific values needed later (for example Paystack's email token).
  provider_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- When the provider says the latest applied event happened. Events can arrive
  -- out of order, and an older one must not overwrite newer state.
  last_event_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);

CREATE INDEX IF NOT EXISTS billing_subscriptions_user_idx
  ON billing_subscriptions (user_id);

-- One row per webhook event handled. Recording it in the same transaction as
-- its effect means a failed attempt is retried and a repeat does nothing.
CREATE TABLE IF NOT EXISTS billing_events (
  provider text NOT NULL CHECK (provider IN ('stripe', 'paystack')),
  event_id text NOT NULL,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);
