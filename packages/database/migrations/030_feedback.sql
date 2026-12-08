-- Help and feedback sent from inside the app, read by staff in the admin
-- console (Users tab). The email is kept so a reply can reach someone even
-- after they delete their account.

CREATE TABLE IF NOT EXISTS feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  email text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('problem', 'idea', 'question', 'other')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  page text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  handled_by uuid REFERENCES auth_users(id) ON DELETE SET NULL,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_status_idx ON feedback (status, created_at DESC);
