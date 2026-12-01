-- The 3-day Pro trial, one account per device, a daily sign-up limit per
-- network, and an audit log of admin actions.
--
-- Device and network identifiers are stored only as keyed hashes (HMAC), never
-- in the clear.

ALTER TABLE auth_users
  -- Set at sign-up: false when this device has already used a trial.
  ADD COLUMN IF NOT EXISTS trial_eligible boolean NOT NULL DEFAULT false,
  -- Set when the email address is confirmed; Pro while it is in the future.
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;

-- Devices an account was created or signed in on. Deleting the account frees
-- the device (ON DELETE CASCADE), so a new account can be made there.
CREATE TABLE IF NOT EXISTS account_devices (
  kind text NOT NULL CHECK (kind IN ('cookie', 'fingerprint')),
  device_hash text NOT NULL,
  network_hash text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, device_hash, user_id)
);
CREATE INDEX IF NOT EXISTS account_devices_user_idx ON account_devices (user_id);

-- Devices that have had a free trial. Kept after the account is deleted, so
-- deleting an account and signing up again does not give a second trial.
CREATE TABLE IF NOT EXISTS trial_claims (
  kind text NOT NULL CHECK (kind IN ('cookie', 'fingerprint')),
  device_hash text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, device_hash)
);

-- New accounts per network, for the daily limit. Rows older than two days are
-- removed when new ones are added.
CREATE TABLE IF NOT EXISTS signup_networks (
  network_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS signup_networks_lookup_idx ON signup_networks (network_hash, created_at);

-- Every action taken with admin rights.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES auth_users (id) ON DELETE SET NULL,
  admin_email text NOT NULL,
  action text NOT NULL,
  target text,
  detail jsonb,
  network_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log (created_at DESC);
