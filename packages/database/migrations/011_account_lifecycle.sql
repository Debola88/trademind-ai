-- Account lifecycle: deactivation (reversible) and a record of accepted terms.

ALTER TABLE auth_users
  -- Set when the user deactivated their own account. An account that is
  -- inactive WITHOUT this date was disabled by the owner and cannot be
  -- reactivated by the user.
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz,
  -- When the Terms and Privacy Policy were accepted at signup, and which version.
  -- Empty for accounts created before this was recorded.
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text;

DO $$
DECLARE
  existing record;
BEGIN
  -- A deactivation date only makes sense on an inactive account.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auth_users_deactivated_check') THEN
    ALTER TABLE auth_users
      ADD CONSTRAINT auth_users_deactivated_check
      CHECK (deactivated_at IS NULL OR is_active = false);
  END IF;

  -- Allow a third kind of email token, for reactivating an account.
  FOR existing IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'auth_email_tokens'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE auth_email_tokens DROP CONSTRAINT %I', existing.conname);
  END LOOP;
  ALTER TABLE auth_email_tokens
    ADD CONSTRAINT auth_email_tokens_purpose_check
    CHECK (purpose IN ('verify_email', 'reset_password', 'reactivate_account'));
END $$;
