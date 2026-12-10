-- Which details (platform, server, login, password; an HMAC, never the
-- password) a managed MetaTrader account was added with. A retry with the same
-- details reuses the account; different details (a corrected password)
-- replace it instead of reusing one that can never sign in.

ALTER TABLE metaapi_managed_accounts ADD COLUMN IF NOT EXISTS details_hash text;
