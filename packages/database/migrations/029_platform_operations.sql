-- Running the platform from the admin console: platform-wide switches (such as
-- pausing all broker trading), in-app announcements, and archived channels.

-- Platform-wide switches the owner can flip at once, with who did it.
CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  value jsonb NOT NULL,
  updated_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A banner shown across the app to everyone, or to one plan, between two times.
CREATE TABLE IF NOT EXISTS announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  tone text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'warning')),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'free', 'pro')),
  link text CHECK (link IS NULL OR link ~ '^/'),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  created_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS announcements_live_idx ON announcements (ends_at);

-- Channels can be archived (hidden, read-only history kept) instead of deleted.
ALTER TABLE channels ADD COLUMN IF NOT EXISTS archived_at timestamptz;
