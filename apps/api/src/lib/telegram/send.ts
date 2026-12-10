// Sending to Telegram. Messages go through telegram_outbox: each is tried at
// once and, if Telegram is down or slow, retried by the send-telegram job with
// backoff. Only Pro users with a linked chat who left the category switched on
// get them (Telegram alerts are a Pro feature).

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { billingEnabled } from "../billing/config";
import { livePlanSql } from "../auth";
import { telegramApi, telegramConfig, type InlineButton, type TelegramConfig } from "./config";

type Db = Pick<PoolClient, "query">;

/** Notification categories that may go to Telegram. */
export const TELEGRAM_CATEGORIES = ["trade_alerts", "account", "product_updates"] as const;
const RETRY_MINUTES = [1, 5, 15, 60];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const IMMEDIATE_TIMEOUT_MS = 4_000;

export type TelegramMessage = { text: string; buttons?: InlineButton[] | null; dedupeKey?: string | null };

/**
 * True when this user should get a Telegram message in this category now
 * (category null: any message at all, i.e. still linked, active and on Pro).
 */
export async function mayTelegram(db: Db, userId: string, category: string | null) {
  const result = await db.query(
    `SELECT 1
       FROM telegram_links AS l
       JOIN auth_users AS users ON users.id = l.user_id
       LEFT JOIN notification_preferences AS np ON np.user_id = users.id AND np.category = $2
      WHERE l.user_id = $1 AND users.is_active = true AND ($2::text IS NULL OR COALESCE(np.telegram, true))
        AND (users.role = 'superadmin' OR (${livePlanSql(billingEnabled())}) = 'pro')`,
    [userId, category],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Queues a message (once per dedupe key) and tries to send it straight away. Never throws. */
export async function queueTelegram(userId: string, category: string, message: TelegramMessage, db: Db = getPool(), fetchImpl: typeof fetch = fetch) {
  const config = telegramConfig();
  if (!config || !(TELEGRAM_CATEGORIES as readonly string[]).includes(category)) return;
  try {
    if (!(await mayTelegram(db, userId, category))) return;
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO telegram_outbox (user_id, text, buttons, dedupe_key) VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
      [userId, message.text.slice(0, 4000), message.buttons?.length ? JSON.stringify(message.buttons) : null, message.dedupeKey ?? null],
    );
    const id = inserted.rows[0]?.id;
    // A short first try: this can run inside the strategy runner, which must not wait on Telegram.
    // Anything not sent now is retried by the send-telegram job.
    if (id) await deliver(db, config, id, fetchImpl, IMMEDIATE_TIMEOUT_MS);
  } catch (error) {
    console.warn("A Telegram message could not be queued.", error);
  }
}

type OutboxRow = { id: string; user_id: string; text: string; buttons: InlineButton[] | null; attempts: number; chat_id: string | null };

/** Sends one queued message. Records success, a retry, or a final failure. */
async function deliver(db: Db, config: TelegramConfig, id: string, fetchImpl: typeof fetch, timeoutMs = 10_000) {
  // Claim it, so the job and an immediate send never both send it.
  const claimed = await db.query<OutboxRow>(
    `UPDATE telegram_outbox AS o SET attempts = o.attempts + 1, next_attempt_at = now() + interval '2 minutes'
      FROM (SELECT id FROM telegram_outbox WHERE id = $1 AND status = 'pending' AND next_attempt_at <= now() FOR UPDATE SKIP LOCKED) AS due
      WHERE o.id = due.id
      RETURNING o.id, o.user_id, o.text, o.buttons, o.attempts,
                (SELECT chat_id::text FROM telegram_links WHERE user_id = o.user_id) AS chat_id`,
    [id],
  );
  const row = claimed.rows[0];
  if (!row) return false;
  // Checked again at send time: a retry may come after the user unlinked or left Pro.
  if (!row.chat_id || !(await mayTelegram(db, row.user_id, null))) {
    await db.query("UPDATE telegram_outbox SET status = 'cancelled', last_error = 'No longer eligible' WHERE id = $1", [id]);
    return false;
  }
  try {
    const sent = await telegramApi<{ message_id: number }>(
      config,
      "sendMessage",
      {
        chat_id: Number(row.chat_id),
        text: row.text,
        disable_web_page_preview: true,
        ...(row.buttons?.length ? { reply_markup: { inline_keyboard: [row.buttons] } } : {}),
      },
      fetchImpl,
      timeoutMs,
    );
    await db.query("UPDATE telegram_outbox SET status = 'sent', sent_at = now(), telegram_message_id = $2, last_error = NULL WHERE id = $1", [id, sent.message_id]);
    return true;
  } catch (error) {
    const code = (error as { code?: number }).code;
    const text = error instanceof Error ? error.message.slice(0, 300) : "Unknown error";
    // 403: the user blocked the bot or deleted the chat. Unlink rather than keep trying.
    if (code === 403) {
      await db.query("DELETE FROM telegram_links WHERE user_id = $1", [row.user_id]);
      await db.query("UPDATE telegram_outbox SET status = 'failed', last_error = $2 WHERE id = $1", [id, text]);
      return false;
    }
    const final = row.attempts >= MAX_ATTEMPTS || code === 400;
    await db.query(
      `UPDATE telegram_outbox SET status = $2, last_error = $3, next_attempt_at = now() + make_interval(mins => $4) WHERE id = $1`,
      [id, final ? "failed" : "pending", text, RETRY_MINUTES[Math.min(row.attempts - 1, RETRY_MINUTES.length - 1)]],
    );
    return false;
  }
}

/** How many of a broadcast are sent straight away; the send-telegram job sends the rest. */
const BROADCAST_NOW = 25;
const BROADCAST_PARALLEL = 5;

/**
 * One message to every user who has Telegram linked, is allowed it (Pro or
 * the owner) and has not switched the category off, except `skipUserId`.
 * Queued in one statement (once per dedupe key per user); the first ones are
 * sent at once, a few at a time, and the send-telegram job sends the rest.
 * Never throws: an announcement is posted whether or not Telegram works.
 */
export async function broadcastTelegram(
  category: (typeof TELEGRAM_CATEGORIES)[number],
  message: { text: string; dedupeKey: string },
  options: { skipUserId?: string | null; db?: Db; fetchImpl?: typeof fetch } = {},
) {
  const { db = getPool(), fetchImpl = fetch, skipUserId = null } = options;
  const config = telegramConfig();
  if (!config) return { queued: 0, sentNow: 0 };
  try {
    const queued = await db.query<{ id: string }>(
      `INSERT INTO telegram_outbox (user_id, text, buttons, dedupe_key)
       SELECT l.user_id, $1, NULL, $2
         FROM telegram_links AS l
         JOIN auth_users AS users ON users.id = l.user_id
         LEFT JOIN notification_preferences AS np ON np.user_id = users.id AND np.category = $3
        WHERE users.is_active = true AND COALESCE(np.telegram, true)
          AND ($4::uuid IS NULL OR l.user_id <> $4::uuid)
          AND (users.role = 'superadmin' OR (${livePlanSql(billingEnabled())}) = 'pro')
       ON CONFLICT (user_id, dedupe_key) DO NOTHING
       RETURNING id`,
      [message.text.slice(0, 4000), message.dedupeKey, category, skipUserId],
    );
    const ids = queued.rows.map((row) => row.id);
    let sentNow = 0;
    const first = ids.slice(0, BROADCAST_NOW);
    for (let start = 0; start < first.length; start += BROADCAST_PARALLEL) {
      const batch = first.slice(start, start + BROADCAST_PARALLEL);
      const results = await Promise.all(batch.map((id) => deliver(db, config, id, fetchImpl, IMMEDIATE_TIMEOUT_MS).catch(() => false)));
      sentNow += results.filter(Boolean).length;
    }
    return { queued: ids.length, sentNow };
  } catch (error) {
    console.warn("A Telegram broadcast could not be queued.", error);
    return { queued: 0, sentNow: 0 };
  }
}

/** The send-telegram job: retries messages that are due. */
export async function sendQueuedTelegram({ db = getPool(), fetchImpl = fetch }: { db?: Db; fetchImpl?: typeof fetch } = {}) {
  const config = telegramConfig();
  if (!config) return { skipped: "Telegram is not configured." };
  const due = await db.query<{ id: string }>(
    "SELECT id FROM telegram_outbox WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY next_attempt_at LIMIT 50",
  );
  let sent = 0;
  for (const row of due.rows) if (await deliver(db, config, row.id, fetchImpl)) sent += 1;
  return { due: due.rows.length, sent };
}

/** Replaces a message's buttons with a line saying what happened (after Approve or Skip). */
export async function markMessageDecided(config: TelegramConfig, chatId: number, messageId: number, originalText: string, outcome: string, fetchImpl: typeof fetch = fetch) {
  try {
    await telegramApi(config, "editMessageText", { chat_id: chatId, message_id: messageId, text: `${originalText}\n\n${outcome}`.slice(0, 4000), disable_web_page_preview: true }, fetchImpl);
  } catch {
    // The decision already happened; a stale message is only cosmetic.
  }
}
