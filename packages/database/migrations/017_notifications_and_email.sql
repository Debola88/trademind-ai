-- In-app notifications, notification preferences, the email outbox and the
-- suppression list. Email consent itself is recorded in consent_records
-- (migration 014); preferences here only cover in-app delivery.

-- In-app delivery per category; email delivery follows the consent records.
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('trade_alerts', 'product_updates', 'marketing', 'community_digest', 'account')),
  in_app boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  link text CHECK (link IS NULL OR link LIKE '/%'),
  -- Collapses repeats of the same event (for example one signal).
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

-- Every email the app means to send, sent by the send-emails job with retries.
CREATE TABLE IF NOT EXISTS email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth_users(id) ON DELETE CASCADE,
  to_email text NOT NULL,
  template text NOT NULL,
  category text NOT NULL,
  variables jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts smallint NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider_id text,
  -- Ties an email to the event that caused it, so a retried job never sends twice.
  dedupe_key text UNIQUE,
  broadcast_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS email_outbox_due_idx ON email_outbox (next_attempt_at) WHERE status = 'queued';

-- Addresses that must not receive non-essential email: hard bounces, spam
-- complaints and one-click unsubscribes from every category.
CREATE TABLE IF NOT EXISTS email_suppressions (
  email text PRIMARY KEY CHECK (email = lower(email)),
  reason text NOT NULL CHECK (reason IN ('bounce', 'complaint', 'unsubscribe_all', 'manual')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Admin broadcasts (product updates, marketing) and what they reached.
CREATE TABLE IF NOT EXISTS email_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  template text NOT NULL,
  category text NOT NULL,
  variables jsonb NOT NULL,
  audience integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Behaviour events for the future assistant, only for users who opted in
-- (consent kind behaviour_analytics). Names are listed in analytics/events.mjs.
CREATE TABLE IF NOT EXISTS user_events (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  event text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_events_user_idx ON user_events (user_id, created_at DESC);
