-- The community: usernames and profiles, channels, direct messages between
-- connected traders, mentions, blocks, reports and moderation.

ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS username text CHECK (username IS NULL OR username ~ '^[a-z0-9_]{3,20}$'),
  ADD COLUMN IF NOT EXISTS display_name text CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 40),
  ADD COLUMN IF NOT EXISTS bio text CHECK (bio IS NULL OR char_length(bio) <= 280),
  -- Set by a moderator; the user can read but not post until then.
  ADD COLUMN IF NOT EXISTS community_banned_until timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS auth_users_username_key ON auth_users (username) WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE CHECK (slug IS NULL OR slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  kind text NOT NULL CHECK (kind IN ('public', 'dm')),
  topic text NOT NULL DEFAULT '' CHECK (char_length(topic) <= 200),
  -- Only admins and moderators may post (announcements).
  read_only boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'public') = (slug IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS channel_members (
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator')),
  last_read_at timestamptz NOT NULL DEFAULT now(),
  muted boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS channel_members_user_idx ON channel_members (user_id);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) <= 4000),
  reply_to uuid REFERENCES messages(id) ON DELETE SET NULL,
  -- A shared strategy (a frozen copy of its rules and test results) or a trade card.
  attachment jsonb,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(body) > 0 OR attachment IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS messages_channel_time_idx ON messages (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_author_time_idx ON messages (author_id, created_at DESC);

-- Connection requests between traders; direct messages need an accepted one.
CREATE TABLE IF NOT EXISTS user_connections (
  requester_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('requested', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);

-- One connection per pair, whichever side asked.
CREATE UNIQUE INDEX IF NOT EXISTS user_connections_pair_idx
  ON user_connections (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  reported_user_id uuid REFERENCES auth_users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('spam', 'abuse', 'scam', 'financial_promotion', 'other')),
  detail text CHECK (detail IS NULL OR char_length(detail) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, message_id)
);

CREATE INDEX IF NOT EXISTS community_reports_open_idx ON community_reports (created_at) WHERE status = 'open';

-- Every moderation decision, never edited.
CREATE TABLE IF NOT EXISTS moderation_actions (
  id bigserial PRIMARY KEY,
  moderator_id uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  target_user_id uuid REFERENCES auth_users(id) ON DELETE CASCADE,
  message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('delete_message', 'timeout', 'ban', 'lift')),
  until timestamptz,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO channels (slug, name, kind, topic, read_only, position) VALUES
  ('announcements', 'announcements', 'public', 'News from the CorraTrade team.', true, 10),
  ('general', 'general', 'public', 'Say hello, talk markets, ask anything.', false, 20),
  ('fx-majors', 'fx-majors', 'public', 'EUR/USD, GBP/USD, USD/JPY and the other majors.', false, 30),
  ('gold-and-commodities', 'gold-and-commodities', 'public', 'Gold, silver and oil.', false, 40),
  ('indices', 'indices', 'public', 'US30, US500, NAS100, GER40 and friends.', false, 50),
  ('crypto-cfds', 'crypto-cfds', 'public', 'Bitcoin and Ethereum CFDs.', false, 60),
  ('strategy-help', 'strategy-help', 'public', 'Building, testing and fixing strategies.', false, 70),
  ('wins-and-lessons', 'wins-and-lessons', 'public', 'What worked, what did not, and why.', false, 80)
ON CONFLICT (slug) DO NOTHING;
