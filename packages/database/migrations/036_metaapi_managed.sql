-- MetaTrader accounts that CorraTrade adds to its own MetaApi account, so a
-- trader connects with just their MT login, password and server. The password
-- goes to MetaApi once and is never stored here. Each row is one account on
-- the platform's MetaApi bill: rows not linked to a connection, or linked to a
-- removed one, are deleted at MetaApi by the cleanup job.

CREATE TABLE IF NOT EXISTS metaapi_managed_accounts (
  metaapi_account_id text PRIMARY KEY,
  -- Kept (as null) when the user is deleted, so the account can still be removed at MetaApi.
  user_id uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  environment text NOT NULL CHECK (environment IN ('practice', 'live')),
  platform text NOT NULL CHECK (platform IN ('mt4', 'mt5')),
  login text NOT NULL,
  server text NOT NULL,
  region text,
  connection_id uuid REFERENCES broker_connections(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set once the account has been deleted at MetaApi.
  removed_at timestamptz
);

CREATE INDEX IF NOT EXISTS metaapi_managed_accounts_user ON metaapi_managed_accounts (user_id) WHERE removed_at IS NULL;

-- Failed attempts to add an account. MetaApi may charge for each one, and
-- recommends not repeating the same failing details: the same details are
-- refused for a while, and each user gets a few failures an hour. The hash is
-- an HMAC (keyed with the app's encryption key) of platform, server, login and
-- password, so the password cannot be recovered from it.
CREATE TABLE IF NOT EXISTS metaapi_failed_attempts (
  attempt_hash text PRIMARY KEY,
  user_id uuid REFERENCES auth_users(id) ON DELETE CASCADE,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS metaapi_failed_attempts_user ON metaapi_failed_attempts (user_id, created_at);
