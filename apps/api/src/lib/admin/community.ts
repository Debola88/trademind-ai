// Admin console: the community. Reports (open and handled), the moderation
// log, muted and banned traders, and channel management.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { AdminError } from "./users";

type Db = Pick<PoolClient, "query">;

export async function getCommunityAdmin(db: Db = getPool()) {
  const [reports, actions, restricted, channels, stats] = await Promise.all([
    db.query(
      `SELECT r.id, r.reason, r.detail, r.status, r.created_at, r.resolved_at, r.message_id, m.body, m.deleted_at IS NOT NULL AS message_deleted,
              m.channel_id, target.id AS reported_id, target.username AS reported, reporter.username AS reporter, resolver.email AS resolved_by
         FROM community_reports AS r
         LEFT JOIN messages AS m ON m.id = r.message_id
         LEFT JOIN auth_users AS target ON target.id = r.reported_user_id
         LEFT JOIN auth_users AS reporter ON reporter.id = r.reporter_id
         LEFT JOIN auth_users AS resolver ON resolver.id = r.resolved_by
        ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 100`,
    ),
    db.query(
      `SELECT a.id, a.action, a.until, a.reason, a.created_at, moderator.email AS moderator, target.username AS target
         FROM moderation_actions AS a
         LEFT JOIN auth_users AS moderator ON moderator.id = a.moderator_id
         LEFT JOIN auth_users AS target ON target.id = a.target_user_id
        ORDER BY a.created_at DESC LIMIT 100`,
    ),
    db.query(
      `SELECT id, email, username, community_banned_until FROM auth_users
        WHERE community_banned_until > now() ORDER BY community_banned_until DESC LIMIT 100`,
    ),
    db.query(
      `SELECT c.id, c.slug, c.name, c.topic, c.read_only, c.position, c.archived_at,
              (SELECT COUNT(*) FROM messages AS m WHERE m.channel_id = c.id AND m.deleted_at IS NULL)::int AS messages,
              (SELECT MAX(created_at) FROM messages AS m WHERE m.channel_id = c.id) AS last_message_at
         FROM channels AS c WHERE c.kind = 'public' ORDER BY (c.archived_at IS NOT NULL), c.position, c.created_at`,
    ),
    db.query<{ messages_7: number; posters_7: number; dms_7: number; connections: number; usernames: number }>(
      `SELECT (SELECT COUNT(*) FROM messages AS m JOIN channels AS c ON c.id = m.channel_id WHERE c.kind = 'public' AND m.created_at > now() - interval '7 days')::int AS messages_7,
              (SELECT COUNT(DISTINCT author_id) FROM messages WHERE created_at > now() - interval '7 days')::int AS posters_7,
              (SELECT COUNT(*) FROM messages AS m JOIN channels AS c ON c.id = m.channel_id WHERE c.kind = 'dm' AND m.created_at > now() - interval '7 days')::int AS dms_7,
              (SELECT COUNT(*) FROM user_connections WHERE status = 'accepted')::int AS connections,
              (SELECT COUNT(*) FROM auth_users WHERE username IS NOT NULL)::int AS usernames`,
    ),
  ]);
  return { reports: reports.rows, actions: actions.rows, restricted: restricted.rows, channels: channels.rows, stats: stats.rows[0] };
}

/** Ends a mute or ban early, recorded in the moderation log. */
export async function liftRestriction(moderatorId: string, userId: string, db: Db = getPool()) {
  const result = await db.query("UPDATE auth_users SET community_banned_until = NULL WHERE id = $1 AND community_banned_until > now()", [userId]);
  if ((result.rowCount ?? 0) === 0) throw new AdminError("That trader is not muted or banned.", 409);
  await db.query("INSERT INTO moderation_actions (moderator_id, target_user_id, action) VALUES ($1, $2, 'lift')", [moderatorId, userId]);
}

const SLUG = /^[a-z0-9-]{2,40}$/;

/** Creates, renames, retopics, reorders, sets read-only, archives or restores a public channel. */
export async function changeChannel(
  input: { action: "create" | "update" | "archive" | "restore"; id?: unknown; slug?: unknown; name?: unknown; topic?: unknown; readOnly?: unknown; position?: unknown },
  db: Db = getPool(),
) {
  const topic = typeof input.topic === "string" ? input.topic.trim().slice(0, 200) : undefined;
  const readOnly = typeof input.readOnly === "boolean" ? input.readOnly : undefined;
  const position = Number.isInteger(input.position) ? Math.max(0, Math.min(10_000, input.position as number)) : undefined;
  if (input.action === "create") {
    const slug = typeof input.slug === "string" ? input.slug.trim().toLowerCase() : "";
    if (!SLUG.test(slug)) throw new AdminError("A channel name is 2 to 40 lowercase letters, numbers and dashes, like fx-majors.");
    try {
      const created = await db.query<{ id: string }>(
        `INSERT INTO channels (slug, name, kind, topic, read_only, position) VALUES ($1, $1, 'public', $2, $3, $4) RETURNING id`,
        [slug, topic ?? "", readOnly ?? false, position ?? 100],
      );
      return { id: created.rows[0].id, slug };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new AdminError("A channel with that name already exists.", 409);
      throw error;
    }
  }
  if (typeof input.id !== "string" || !/^[0-9a-f-]{36}$/i.test(input.id)) throw new AdminError("Choose a channel.");
  const before = await db.query<{ slug: string; topic: string; read_only: boolean; position: number; archived_at: Date | null }>(
    "SELECT slug, topic, read_only, position, archived_at FROM channels WHERE id = $1 AND kind = 'public'",
    [input.id],
  );
  if (!before.rows[0]) throw new AdminError("That channel was not found.", 404);
  if (input.action === "archive" || input.action === "restore") {
    if (input.action === "archive" && before.rows[0].slug === "general") throw new AdminError("#general cannot be archived.", 409);
    await db.query(`UPDATE channels SET archived_at = ${input.action === "archive" ? "now()" : "NULL"} WHERE id = $1`, [input.id]);
    return { id: input.id, slug: before.rows[0].slug, before: before.rows[0] };
  }
  let slug: string | undefined;
  if (input.name !== undefined) {
    slug = typeof input.name === "string" ? input.name.trim().toLowerCase() : "";
    if (!SLUG.test(slug)) throw new AdminError("A channel name is 2 to 40 lowercase letters, numbers and dashes.");
  }
  try {
    await db.query(
      `UPDATE channels SET slug = COALESCE($2, slug), name = COALESCE($2, name), topic = COALESCE($3, topic),
              read_only = COALESCE($4, read_only), position = COALESCE($5, position) WHERE id = $1`,
      [input.id, slug ?? null, topic ?? null, readOnly ?? null, position ?? null],
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AdminError("A channel with that name already exists.", 409);
    throw error;
  }
  return { id: input.id, slug: slug ?? before.rows[0].slug, before: before.rows[0] };
}

/**
 * Mutes (for `hours`) or bans a trader from posting, without a report, from
 * their user page. Staff and the owner cannot be restricted this way.
 */
export async function restrictUser(moderatorId: string, userId: string, input: { action: unknown; hours?: unknown; reason?: unknown }, db: Db = getPool()) {
  if (input.action !== "timeout" && input.action !== "ban") throw new AdminError("Choose mute or ban.");
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 300) : "";
  if (!reason) throw new AdminError("Say why. It is kept in the moderation log.");
  const target = (await db.query<{ role: string }>("SELECT role FROM auth_users WHERE id = $1", [userId])).rows[0];
  if (!target) throw new AdminError("That account was not found.", 404);
  if (target.role !== "user") throw new AdminError("Staff accounts cannot be muted or banned. Remove their staff access first.", 409);
  const hours = input.action === "ban" ? 24 * 365 * 10 : Math.min(Math.max(Math.round(Number(input.hours) || 24), 1), 24 * 30);
  await db.query("UPDATE auth_users SET community_banned_until = now() + ($2 * interval '1 hour') WHERE id = $1", [userId, hours]);
  await db.query(
    "INSERT INTO moderation_actions (moderator_id, target_user_id, action, until, reason) VALUES ($1, $2, $3, now() + ($4 * interval '1 hour'), $5)",
    [moderatorId, userId, input.action, hours, reason],
  );
  return { action: input.action, hours, reason };
}
