-- Trade journal: the user's review of a closed trade (paper or broker).
-- The note already kept on a paper trade (paper_trades.journal) is unchanged;
-- this adds the structured review that the journal's insights are built from.

CREATE TABLE IF NOT EXISTS trade_journal (
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  -- Which kind of trade, and its id in paper_trades or order_intents.
  trade_kind text NOT NULL CHECK (trade_kind IN ('paper', 'broker')),
  trade_id uuid NOT NULL,
  -- Did the trade follow the user's own rules?
  followed_plan text CHECK (followed_plan IN ('yes', 'partly', 'no')),
  -- How the user felt (a fixed list, see packages/shared/src/journal/journal.mjs).
  moods text[] NOT NULL DEFAULT '{}',
  -- What happened in the trade (a fixed list).
  tags text[] NOT NULL DEFAULT '{}',
  lesson text NOT NULL DEFAULT '' CHECK (char_length(lesson) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, trade_kind, trade_id)
);
