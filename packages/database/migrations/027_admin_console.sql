-- Admin console: staff given access tab by tab, free Pro until a date,
-- "set your password" invitations, daily activity, notes, and step-up checks.

-- Accounts are "user", "staff" (access granted tab by tab) or "superadmin"
-- (the owner). Existing admins become the superadmin.
ALTER TABLE auth_users DROP CONSTRAINT IF EXISTS auth_users_role_check;
UPDATE auth_users SET role = 'superadmin' WHERE role = 'admin';
ALTER TABLE auth_users
  ADD CONSTRAINT auth_users_role_check CHECK (role IN ('user', 'staff', 'superadmin'));

-- What each staff member may open and do (see packages/shared/src/permissions.mjs).
CREATE TABLE IF NOT EXISTS staff_permissions (
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission ~ '^[a-z]+\.[a-z_]+$'),
  granted_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission)
);

-- Pro given free by the owner or staff, until this time. Counted as Pro while
-- it is in the future, so it ends by itself.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS comp_pro_until timestamptz;
-- A reminder is sent a few days before; this stops it being sent twice.
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS comp_reminder_sent_at timestamptz;

-- When the session last confirmed its authenticator code for a sensitive admin action.
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS step_up_at timestamptz;

-- Single-use links: add "set_password" for accounts the admin creates.
DO $$
DECLARE
  existing record;
BEGIN
  FOR existing IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'auth_email_tokens'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE auth_email_tokens DROP CONSTRAINT %I', existing.conname);
  END LOOP;
  ALTER TABLE auth_email_tokens
    ADD CONSTRAINT auth_email_tokens_purpose_check
    CHECK (purpose IN ('verify_email', 'reset_password', 'reactivate_account', 'set_password'));
END $$;

-- One row per user per day they used the app (from the heartbeat), so daily,
-- weekly and monthly active users have a history. Not behaviour tracking.
CREATE TABLE IF NOT EXISTS user_activity_days (
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  day date NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS user_activity_days_day_idx ON user_activity_days (day);

-- Internal notes about an account, visible to staff only.
CREATE TABLE IF NOT EXISTS admin_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  author_id uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  author_email text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_notes_user_idx ON admin_notes (user_id, created_at DESC);

-- Sorting and searching the users table.
CREATE INDEX IF NOT EXISTS auth_users_created_idx ON auth_users (created_at DESC);
