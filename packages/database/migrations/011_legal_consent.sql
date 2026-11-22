-- Records acceptance of the Terms of Service and Privacy Policy at sign-up.
-- Existing accounts predate consent recording and remain NULL.
ALTER TABLE auth_users
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS privacy_version text,
  ADD COLUMN IF NOT EXISTS consented_at timestamptz;
