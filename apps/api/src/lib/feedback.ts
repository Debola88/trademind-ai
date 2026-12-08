// Help and feedback from inside the app, and the staff inbox that reads it.

import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

export const FEEDBACK_KINDS = ["problem", "idea", "question", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export class FeedbackError extends Error {}

/** Saves one message. At most 10 a day per person, so the inbox cannot be flooded. */
export async function sendFeedback(user: { id: string; email: string }, input: Record<string, unknown>, db: Db = getPool()) {
  const kind = FEEDBACK_KINDS.includes(input.kind as FeedbackKind) ? (input.kind as FeedbackKind) : "other";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) throw new FeedbackError("Write a message first.");
  if (body.length > 4000) throw new FeedbackError("Keep it under 4,000 characters.");
  const page = typeof input.page === "string" && input.page.startsWith("/") ? input.page.slice(0, 200) : null;
  const today = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM feedback WHERE user_id = $1 AND created_at > now() - interval '1 day'", [user.id]);
  if ((today.rows[0]?.n ?? 0) >= 10) throw new FeedbackError("You have sent a lot today. Please wait until tomorrow, or email us.");
  const saved = await db.query<{ id: string }>("INSERT INTO feedback (user_id, email, kind, body, page) VALUES ($1, $2, $3, $4, $5) RETURNING id", [user.id, user.email.toLowerCase(), kind, body, page]);
  return { id: saved.rows[0].id };
}

export async function listFeedback(status: "open" | "done" | "all", db: Db = getPool()) {
  const result = await db.query<{ id: string; user_id: string | null; email: string; username: string | null; kind: string; body: string; page: string | null; status: string; handled_by: string | null; handled_at: Date | null; created_at: Date }>(
    `SELECT f.id, f.user_id, f.email, u.username, f.kind, f.body, f.page, f.status, h.email AS handled_by, f.handled_at, f.created_at
       FROM feedback AS f
       LEFT JOIN auth_users AS u ON u.id = f.user_id
       LEFT JOIN auth_users AS h ON h.id = f.handled_by
      WHERE ($1 = 'all' OR f.status = $1)
      ORDER BY f.created_at DESC LIMIT 200`,
    [status],
  );
  const counts = await db.query<{ open: number }>("SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open FROM feedback");
  return {
    open: counts.rows[0]?.open ?? 0,
    items: result.rows.map((row) => ({ ...row, handled_at: row.handled_at?.toISOString() ?? null, created_at: row.created_at.toISOString() })),
  };
}

/** Marks a message handled, or reopens it. */
export async function setFeedbackStatus(id: string, done: boolean, staffId: string, db: Db = getPool()) {
  const result = await db.query(
    done
      ? "UPDATE feedback SET status = 'done', handled_by = $2, handled_at = now() WHERE id = $1"
      : "UPDATE feedback SET status = 'open', handled_by = NULL, handled_at = NULL WHERE id = $1 AND $2::uuid IS NOT NULL",
    [id, staffId],
  );
  return (result.rowCount ?? 0) > 0;
}
