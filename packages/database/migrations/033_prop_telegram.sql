-- Prop Challenge Guard and Telegram alerts.

-- A running strategy can be marked as a prop-firm challenge: the firm's rules
-- (a snapshot, so later preset changes do not move the goalposts), the phase,
-- the risk per trade, the safety buffer and when it started. NULL = not a challenge.
ALTER TABLE strategy_deployments ADD COLUMN IF NOT EXISTS prop_challenge jsonb;

-- Telegram: one linked chat per user, and a chat belongs to one user.
CREATE TABLE IF NOT EXISTS telegram_links (
  user_id uuid PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  chat_id bigint NOT NULL UNIQUE,
  telegram_username text,
  linked_at timestamptz NOT NULL DEFAULT now()
);

-- One-time codes that link a chat (the user sends /start <code> to the bot).
-- Only a hash is stored; codes last 10 minutes and work once.
CREATE TABLE IF NOT EXISTS telegram_link_codes (
  code_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telegram_link_codes_user_idx ON telegram_link_codes (user_id);

-- Messages waiting to go to Telegram, retried with backoff by the send-telegram job.
CREATE TABLE IF NOT EXISTS telegram_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 4000),
  -- Inline buttons, e.g. Approve / Skip for an order waiting for approval.
  buttons jsonb,
  dedupe_key text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  telegram_message_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS telegram_outbox_due_idx ON telegram_outbox (next_attempt_at) WHERE status = 'pending';

-- Per-category switch for Telegram, next to in-app (on by default once linked).
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS telegram boolean NOT NULL DEFAULT true;
