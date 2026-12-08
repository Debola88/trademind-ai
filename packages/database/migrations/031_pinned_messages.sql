-- Moderators can pin up to three messages in a public channel (for example
-- the rules, or the latest announcement). Pins and unpins go in the
-- moderation log.

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_by uuid REFERENCES auth_users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS messages_pinned_idx ON messages (channel_id, pinned_at DESC) WHERE pinned_at IS NOT NULL;

DO $$
DECLARE
  existing record;
BEGIN
  FOR existing IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'moderation_actions'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%action%'
  LOOP
    EXECUTE format('ALTER TABLE moderation_actions DROP CONSTRAINT %I', existing.conname);
  END LOOP;
  ALTER TABLE moderation_actions
    ADD CONSTRAINT moderation_actions_action_check CHECK (action IN ('delete_message', 'timeout', 'ban', 'lift', 'pin', 'unpin'));
END $$;
