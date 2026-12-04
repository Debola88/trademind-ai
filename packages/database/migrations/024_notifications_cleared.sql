-- Clearing hides notifications from the bell. Rows stay so their dedupe_key
-- still stops a retried event from bringing a cleared notification back.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cleared_at timestamptz;

DROP INDEX IF EXISTS notifications_user_idx;
CREATE INDEX IF NOT EXISTS notifications_user_visible_idx ON notifications (user_id, created_at DESC) WHERE cleared_at IS NULL;
