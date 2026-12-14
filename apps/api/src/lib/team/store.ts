// Teams (see migration 041). The owner invites by email, a member accepts
// while signed in with that address, and while they are a member they share
// the owner's plan. The owner can read what a member is running and has done
// (never broker credentials or balances) and can remove them at any time.
// Every read of a member's data goes through an active membership row.

import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { acceptRefusal, inviteRefusal, normalizeInviteEmail } from "@trademind/shared/team/team";
import { ACTIVITY_MAX_ROWS, activityLog, type ActivityRow } from "../activity-log";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export class TeamError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export type TeamMemberView = {
  id: string;
  email: string;
  status: "invited" | "active";
  since: string;
  /** Only for active members. */
  stats: { running: number; paused: number; liveRunning: number; closedTrades30d: number; netR30d: number | null; tradingHalted: boolean; lastActivity: string | null } | null;
};

/** The team the person owns: its members and open invites. */
export async function ownerTeam(ownerId: string, db: Db = getPool()): Promise<TeamMemberView[]> {
  const result = await db.query<{
    id: string; invite_email: string; status: "invited" | "active"; invited_at: Date; accepted_at: Date | null; member_id: string | null; email: string | null;
    running: string | null; paused: string | null; live_running: string | null; closed30: string | null; net_r: string | null; halted: Date | null; last_activity: Date | null;
  }>(
    `SELECT tm.id, tm.invite_email, tm.status, tm.invited_at, tm.accepted_at, tm.member_id, u.email,
            m.running, m.paused, m.live_running, t.closed30, t.net_r, u.trading_halted_at AS halted, a.last_activity
       FROM team_members AS tm
       LEFT JOIN auth_users AS u ON u.id = tm.member_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE d.status = 'active') AS running,
                COUNT(*) FILTER (WHERE d.status = 'paused') AS paused,
                COUNT(*) FILTER (WHERE d.status = 'active' AND d.mode = 'broker') AS live_running
           FROM strategy_deployments AS d WHERE d.user_id = tm.member_id) AS m ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS closed30, SUM(r) AS net_r FROM (
           SELECT p.pnl_usd / NULLIF(p.risk_usd, 0) AS r FROM paper_trades AS p
            WHERE p.session_id = tm.member_id AND p.status = 'CLOSED' AND p.closed_at > GREATEST(now() - interval '30 days', tm.accepted_at)
           UNION ALL
           SELECT o.realized_pnl / NULLIF(o.risk_amount, 0) FROM order_intents AS o
            WHERE o.user_id = tm.member_id AND o.state = 'closed' AND o.closed_at > GREATEST(now() - interval '30 days', tm.accepted_at) AND o.realized_pnl IS NOT NULL
         ) AS closed) AS t ON true
       LEFT JOIN LATERAL (
         SELECT GREATEST(
           (SELECT MAX(created_at) FROM execution_audit_log WHERE user_id = tm.member_id AND created_at >= tm.accepted_at),
           (SELECT MAX(created_at) FROM deployment_events WHERE user_id = tm.member_id AND created_at >= tm.accepted_at)) AS last_activity) AS a ON true
      WHERE tm.owner_id = $1
      ORDER BY tm.status, tm.invited_at`,
    [ownerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    email: row.email ?? row.invite_email,
    status: row.status,
    since: (row.accepted_at ?? row.invited_at).toISOString(),
    stats:
      row.status === "active"
        ? {
            running: Number(row.running ?? 0),
            paused: Number(row.paused ?? 0),
            liveRunning: Number(row.live_running ?? 0),
            closedTrades30d: Number(row.closed30 ?? 0),
            netR30d: row.net_r === null ? null : Number(row.net_r),
            tradingHalted: row.halted !== null,
            lastActivity: row.last_activity ? row.last_activity.toISOString() : null,
          }
        : null,
  }));
}

/** The team a person belongs to as a member, if any. */
export async function membershipOf(userId: string, db: Db = getPool()) {
  const result = await db.query<{ email: string; accepted_at: Date }>(
    `SELECT o.email, tm.accepted_at FROM team_members AS tm JOIN auth_users AS o ON o.id = tm.owner_id
      WHERE tm.member_id = $1 AND tm.status = 'active'`,
    [userId],
  );
  const row = result.rows[0];
  return row ? { ownerEmail: row.email, since: row.accepted_at.toISOString() } : null;
}

/** Sends (or re-issues) an invite. The link's token is returned once; only its hash is stored. */
export async function inviteMember(owner: { id: string; email: string }, rawEmail: unknown, seats: number) {
  const email = normalizeInviteEmail(rawEmail);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    // One invite at a time per owner, so two requests cannot both take the last seat.
    await client.query("SELECT id FROM auth_users WHERE id = $1 FOR UPDATE", [owner.id]);
    const state = await client.query<{ taken: string; is_member: boolean; existing: string | null }>(
      `SELECT (SELECT COUNT(*) FROM team_members WHERE owner_id = $1)::text AS taken,
              EXISTS (SELECT 1 FROM team_members WHERE member_id = $1 AND status = 'active') AS is_member,
              (SELECT id::text FROM team_members WHERE owner_id = $1 AND lower(invite_email) = $2 AND status = 'invited') AS existing`,
      [owner.id, email ?? ""],
    );
    const row = state.rows[0];
    const refusal = inviteRefusal({ email, ownerEmail: owner.email, seats, taken: Number(row.taken), ownerIsMember: row.is_member, alreadyInvited: row.existing !== null });
    if (refusal) throw new TeamError(refusal, 400);
    const taken = await client.query("SELECT 1 FROM team_members WHERE owner_id = $1 AND lower(invite_email) = $2 AND status = 'active'", [owner.id, email]);
    if ((taken.rowCount ?? 0) > 0) throw new TeamError("That person is already on your team.", 409);
    const token = randomBytes(32).toString("base64url");
    if (row.existing) {
      await client.query("UPDATE team_members SET token_hash = $2, invited_at = now() WHERE id = $1", [row.existing, hashOf(token)]);
    } else {
      await client.query("INSERT INTO team_members (owner_id, invite_email, token_hash, status) VALUES ($1, $2, $3, 'invited')", [owner.id, email, hashOf(token)]);
    }
    await client.query("COMMIT");
    return { token, email: email as string };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function loadInvite(token: string, db: Db) {
  if (!TOKEN.test(token)) return null;
  const result = await db.query<{ id: string; invite_email: string; owner_id: string; owner_email: string }>(
    `SELECT tm.id, tm.invite_email, tm.owner_id, o.email AS owner_email
       FROM team_members AS tm JOIN auth_users AS o ON o.id = tm.owner_id
      WHERE tm.token_hash = $1 AND tm.status = 'invited' AND o.is_active = true`,
    [hashOf(token)],
  );
  const row = result.rows[0];
  return row ? { id: row.id, inviteEmail: row.invite_email, ownerId: row.owner_id, ownerEmail: row.owner_email } : null;
}

/** What an invite link is for, shown before the person accepts. */
export async function inviteInfo(token: string, db: Db = getPool()) {
  const invite = await loadInvite(token, db);
  return invite ? { ownerEmail: invite.ownerEmail, inviteEmail: invite.inviteEmail } : null;
}

export async function acceptInvite(user: { id: string; email: string }, token: string) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const invite = await loadInvite(token, client);
    const state = await client.query<{ is_member: boolean; owns: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM team_members WHERE member_id = $1 AND status = 'active') AS is_member,
              EXISTS (SELECT 1 FROM team_members WHERE owner_id = $1) AS owns`,
      [user.id],
    );
    const refusal = acceptRefusal({ invite, userEmail: user.email, userIsMember: state.rows[0].is_member, userIsOwnerOfTeam: state.rows[0].owns });
    if (refusal || !invite) throw new TeamError(refusal ?? "This invite link is not valid.", 400);
    if (invite.ownerId === user.id) throw new TeamError("You cannot join your own team.", 400);
    await client.query("UPDATE team_members SET member_id = $2, status = 'active', token_hash = NULL, accepted_at = now() WHERE id = $1", [invite.id, user.id]);
    await client.query("COMMIT");
    return { ownerEmail: invite.ownerEmail };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Removes a member or cancels an invite. Only the owner of the row can. */
export async function removeFromTeam(ownerId: string, rowId: string, db: Db = getPool()) {
  const result = await db.query("DELETE FROM team_members WHERE id = $1 AND owner_id = $2", [rowId, ownerId]);
  if ((result.rowCount ?? 0) === 0) throw new TeamError("That team member was not found.", 404);
}

export async function leaveTeam(memberId: string, db: Db = getPool()) {
  const result = await db.query("DELETE FROM team_members WHERE member_id = $1 AND status = 'active'", [memberId]);
  if ((result.rowCount ?? 0) === 0) throw new TeamError("You are not in a team.", 404);
}

/**
 * Every member's activity in one list, oldest first, each row marked with the
 * member's email. Only what happened since each person joined: the owner never
 * sees a member's history from before they agreed to share it.
 */
export async function teamActivity(ownerId: string, range: { from: Date; to: Date }, db: Db = getPool()) {
  const members = await db.query<{ member_id: string; email: string; accepted_at: Date }>(
    `SELECT tm.member_id, u.email, tm.accepted_at FROM team_members AS tm JOIN auth_users AS u ON u.id = tm.member_id WHERE tm.owner_id = $1 AND tm.status = 'active' ORDER BY u.email`,
    [ownerId],
  );
  const rows: Array<ActivityRow & { member: string }> = [];
  let truncated = false;
  for (const member of members.rows) {
    const from = new Date(Math.max(range.from.getTime(), member.accepted_at.getTime()));
    if (from >= range.to) continue;
    const log = await activityLog(member.member_id, { from, to: range.to }, db);
    truncated ||= log.truncated;
    for (const row of log.rows) rows.push({ ...row, member: member.email });
    // One file, one limit: a big team does not build an unbounded list in memory.
    if (rows.length >= ACTIVITY_MAX_ROWS) {
      truncated = true;
      break;
    }
  }
  rows.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  return { rows: rows.slice(0, ACTIVITY_MAX_ROWS), truncated };
}
