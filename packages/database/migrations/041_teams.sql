-- Teams: an owner on a paid plan invites people by email. Members keep their
-- own workspace, strategies and broker accounts, get the owner's plan while
-- they are members, and the owner can see (read only) what they are running.
-- A person is in at most one team, and an owner is never a member.

CREATE TABLE IF NOT EXISTS team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  -- Set when the invite is accepted.
  member_id uuid REFERENCES auth_users(id) ON DELETE CASCADE,
  invite_email text NOT NULL CHECK (char_length(invite_email) BETWEEN 3 AND 254),
  -- Only a hash of the invite link's token is kept.
  token_hash text UNIQUE,
  status text NOT NULL CHECK (status IN ('invited', 'active')),
  invited_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  CHECK ((status = 'active') = (member_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS team_members_one_team_idx ON team_members (member_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS team_members_invite_idx ON team_members (owner_id, lower(invite_email));
CREATE INDEX IF NOT EXISTS team_members_owner_idx ON team_members (owner_id, status);
