-- People who asked to be told when registration opens. An address is kept once.
CREATE TABLE IF NOT EXISTS waitlist_entries (
  email text PRIMARY KEY CHECK (email = lower(email) AND length(email) <= 254),
  joined_at timestamptz NOT NULL DEFAULT now(),
  -- Set when the person was invited, so the same list can be worked through in order.
  invited_at timestamptz
);
