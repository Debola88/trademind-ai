-- Two-step sign-in with an authenticator app. The secret is encrypted with
-- APP_ENCRYPTION_KEY (see apps/api/src/lib/crypto.ts), never stored in plain text.
ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS totp_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS totp_pending_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz,
  -- The last accepted 30-second step, so one code cannot be used twice.
  ADD COLUMN IF NOT EXISTS totp_last_step bigint;

-- Single-use backup codes, stored as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS auth_recovery_codes (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

-- The short-lived "password was right, now enter your code" step of sign-in.
CREATE TABLE IF NOT EXISTS auth_two_factor_challenges (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  remember boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_two_factor_challenges_expiry_idx
  ON auth_two_factor_challenges (expires_at);
