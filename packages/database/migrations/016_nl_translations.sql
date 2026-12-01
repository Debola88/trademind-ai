-- Every "describe your strategy in words" request: what the trader wrote, what
-- the model returned, whether it validated and how many repair rounds it took.
-- Used for the monthly allowance and to review translation quality.
CREATE TABLE IF NOT EXISTS nl_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('create', 'edit')),
  input_text text NOT NULL CHECK (char_length(input_text) BETWEEN 1 AND 4000),
  output jsonb,
  valid boolean NOT NULL,
  repair_rounds smallint NOT NULL DEFAULT 0,
  model text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nl_translations_user_month_idx ON nl_translations (user_id, created_at DESC);
