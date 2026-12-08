// In-app announcements: a short banner shown across the app between two
// times, to everyone or to one plan.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { AdminError } from "./users";

type Db = Pick<PoolClient, "query">;

export type Announcement = { id: string; body: string; tone: "info" | "warning"; audience: "all" | "free" | "pro"; link: string | null; startsAt: string; endsAt: string; createdAt?: string };

const toAnnouncement = (row: { id: string; body: string; tone: string; audience: string; link: string | null; starts_at: Date; ends_at: Date; created_at?: Date }): Announcement => ({
  id: row.id,
  body: row.body,
  tone: row.tone as Announcement["tone"],
  audience: row.audience as Announcement["audience"],
  link: row.link,
  startsAt: row.starts_at.toISOString(),
  endsAt: row.ends_at.toISOString(),
  createdAt: row.created_at?.toISOString(),
});

export async function listAnnouncements(db: Db = getPool()) {
  const result = await db.query("SELECT id, body, tone, audience, link, starts_at, ends_at, created_at FROM announcements ORDER BY created_at DESC LIMIT 50").catch(() => ({ rows: [] }));
  return result.rows.map(toAnnouncement);
}

export async function createAnnouncement(input: Record<string, unknown>, createdBy: string, db: Db = getPool()) {
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body || body.length > 300) throw new AdminError("Write the announcement (up to 300 characters).");
  const tone = input.tone === "warning" ? "warning" : "info";
  const audience = input.audience === "free" || input.audience === "pro" ? input.audience : "all";
  const link = typeof input.link === "string" && input.link.trim() ? input.link.trim() : null;
  if (link && !/^\/[^\s]*$/.test(link)) throw new AdminError("The link must be a page in the app, starting with /.");
  // No start time means "now" by the database clock, so it shows at once.
  const startsAt = typeof input.startsAt === "string" && Number.isFinite(Date.parse(input.startsAt)) ? new Date(input.startsAt) : null;
  const endsAt = typeof input.endsAt === "string" && Number.isFinite(Date.parse(input.endsAt)) ? new Date(input.endsAt) : null;
  if (!endsAt || endsAt.getTime() <= (startsAt ?? new Date()).getTime()) throw new AdminError("Choose when it stops showing (after it starts).");
  const created = await db.query<{ id: string }>(
    "INSERT INTO announcements (body, tone, audience, link, starts_at, ends_at, created_by) VALUES ($1, $2, $3, $4, COALESCE($5, now()), $6, $7) RETURNING id",
    [body, tone, audience, link, startsAt, endsAt, createdBy],
  );
  return { id: created.rows[0].id };
}

/** Stops an announcement showing now. */
export async function endAnnouncement(id: string, db: Db = getPool()) {
  const result = await db.query("UPDATE announcements SET ends_at = GREATEST(starts_at + interval '1 second', now()) WHERE id = $1 AND ends_at > now()", [id]);
  if ((result.rowCount ?? 0) === 0) throw new AdminError("That announcement is not showing.", 409);
}

/** What a signed-in user should see now, for their plan. */
export async function liveAnnouncements(plan: "free" | "pro", db: Db = getPool()) {
  const result = await db
    .query(
      `SELECT id, body, tone, audience, link, starts_at, ends_at FROM announcements
        WHERE starts_at <= now() AND ends_at > now() AND audience IN ('all', $1) ORDER BY starts_at DESC LIMIT 3`,
      [plan],
    )
    .catch(() => ({ rows: [] }));
  return result.rows.map(toAnnouncement);
}
