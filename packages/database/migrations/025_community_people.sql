-- Community people features: changeable usernames, online status and last
-- seen, finding traders by username, and reporting a trader (not only a
-- message).

ALTER TABLE auth_users
  -- When the user was last active in the app (a heartbeat while it is open).
  -- Shown only to the user's connections.
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS username_changed_at timestamptz;

-- A username someone gave up is held for 30 days, so nobody else can take it
-- straight away and pass themselves off as its previous owner. The previous
-- owner can take it back.
CREATE TABLE IF NOT EXISTS username_holds (
  username text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  held_until timestamptz NOT NULL
);

-- Finding traders by the start of their username.
CREATE INDEX IF NOT EXISTS auth_users_username_prefix_idx
  ON auth_users (username text_pattern_ops) WHERE username IS NOT NULL;

-- One open report per reporter per trader when the report is about the
-- person rather than one message (message reports are already one per message).
CREATE UNIQUE INDEX IF NOT EXISTS community_reports_open_user_idx
  ON community_reports (reporter_id, reported_user_id)
  WHERE message_id IS NULL AND status = 'open';
