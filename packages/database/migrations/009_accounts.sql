-- Accounts: roles, plans, email verification, and single-use email tokens.

-- Adds the columns and upgrades the accounts that exist at this moment (they
-- were all created by the workspace owner) to verified Pro admins. The upgrade
-- runs only when the columns are first added, so applying this migration a
-- second time can never promote an account that signed up later.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'auth_users' AND column_name = 'role'
  ) THEN
    ALTER TABLE auth_users
      ADD COLUMN role text NOT NULL DEFAULT 'user'
        CONSTRAINT auth_users_role_check CHECK (role IN ('user', 'admin')),
      ADD COLUMN plan text NOT NULL DEFAULT 'free'
        CONSTRAINT auth_users_plan_check CHECK (plan IN ('free', 'pro')),
      ADD COLUMN email_verified_at timestamptz;

    UPDATE auth_users
    SET role = 'admin', plan = 'pro', email_verified_at = now();
  END IF;
END $$;

-- Verification and password-reset tokens. Only a hash is stored, each token
-- works once, and it expires.
CREATE TABLE IF NOT EXISTS auth_email_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_email_tokens_user_idx
  ON auth_email_tokens (user_id, purpose);
