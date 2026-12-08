-- Grouped notifications: one bell item per direct-message conversation that
-- counts new messages ("3 new messages from @ada") instead of one per message.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS group_count integer NOT NULL DEFAULT 1 CHECK (group_count >= 1);
