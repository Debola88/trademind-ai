// Linking a user's Telegram chat to their account.
//
// The app shows a "Connect Telegram" link to t.me/<bot>?start=<code>. Opening
// it sends "/start <code>" to the bot, and the webhook claims the code for that
// chat. Codes are random, stored only as a hash, last 10 minutes and work once.

import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export const LINK_CODE_MINUTES = 10;
const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

/** A new one-time code for this user; older unused codes stop working. */
export async function createLinkCode(userId: string, db: Db = getPool()) {
  // Telegram allows A-Z a-z 0-9 _ - in a start parameter, up to 64 characters.
  const code = randomBytes(24).toString("base64url");
  await db.query("DELETE FROM telegram_link_codes WHERE user_id = $1 AND used_at IS NULL", [userId]);
  await db.query(
    `INSERT INTO telegram_link_codes (code_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [hashCode(code), userId, LINK_CODE_MINUTES],
  );
  return code;
}

/**
 * Claims a code for a chat. Returns the user it links, or null when the code is
 * unknown, used or expired. A chat linked to another account moves to this one.
 */
export async function claimLinkCode(code: string, chatId: number, telegramUsername: string | null, db: Db = getPool()) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null;
  const claimed = await db.query<{ user_id: string }>(
    `UPDATE telegram_link_codes SET used_at = now()
      WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashCode(code)],
  );
  const userId = claimed.rows[0]?.user_id;
  if (!userId) return null;
  await db.query("DELETE FROM telegram_links WHERE chat_id = $1 AND user_id <> $2", [chatId, userId]);
  await db.query(
    `INSERT INTO telegram_links (user_id, chat_id, telegram_username) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET chat_id = EXCLUDED.chat_id, telegram_username = EXCLUDED.telegram_username, linked_at = now()`,
    [userId, chatId, telegramUsername?.slice(0, 64) ?? null],
  );
  return userId;
}

export async function linkedChat(userId: string, db: Db = getPool()) {
  const result = await db.query<{ chat_id: string; telegram_username: string | null; linked_at: Date }>(
    "SELECT chat_id::text, telegram_username, linked_at FROM telegram_links WHERE user_id = $1",
    [userId],
  );
  const row = result.rows[0];
  return row ? { chatId: Number(row.chat_id), username: row.telegram_username, linkedAt: row.linked_at.toISOString() } : null;
}

export async function userForChat(chatId: number, db: Db = getPool()) {
  const result = await db.query<{ user_id: string }>("SELECT user_id FROM telegram_links WHERE chat_id = $1", [chatId]);
  return result.rows[0]?.user_id ?? null;
}

/** Unlinks; messages still waiting to be sent are cancelled. */
export async function unlinkTelegram(userId: string, db: Db = getPool()) {
  const removed = await db.query("DELETE FROM telegram_links WHERE user_id = $1", [userId]);
  await db.query("UPDATE telegram_outbox SET status = 'cancelled' WHERE user_id = $1 AND status = 'pending'", [userId]);
  return (removed.rowCount ?? 0) > 0;
}
