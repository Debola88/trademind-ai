// Every email goes through the outbox:
//
//   queueEmail()       checks the user's consent for the email's category and
//                      the suppression list, then stores it. Transactional
//                      emails (security, account, trade approvals) skip consent.
//   sendQueuedEmails() the "send-emails" job: renders, sends through Resend with
//                      List-Unsubscribe headers, retries failures with backoff,
//                      and checks consent again in case it was withdrawn.
//
// The outbox gives one place to see what was sent, makes retries safe
// (dedupe_key) and keeps slow email sending out of user requests.

import type { PoolClient } from "pg";
import { BRAND_NAME } from "@trademind/shared/brand";
import { getTemplate, renderEmail } from "@trademind/shared/email/templates";
import { consentCovers, currentConsents, type ConsentKind } from "../consent/store";
import { sendEmail, siteUrl, type EmailMessage } from "../email";
import { getPool } from "../market-data-store";
import { oneClickUnsubscribeUrl, preferencesUrl, unsubscribePageUrl, type UnsubscribeCategory } from "./links";

type Db = Pick<PoolClient, "query">;

export const MAX_ATTEMPTS = 5;
const BATCH = 40;

export type QueueResult = { queued: true; id: string } | { queued: false; reason: "no_consent" | "suppressed" | "duplicate" };

/** Whether non-essential email of this category may go to this user now. */
export async function mayEmail(db: Db, userId: string | null, email: string, category: string) {
  if (category === "transactional") return { ok: true as const };
  const suppressed = await db.query("SELECT 1 FROM email_suppressions WHERE email = $1", [email.toLowerCase()]);
  if ((suppressed.rowCount ?? 0) > 0) return { ok: false as const, reason: "suppressed" as const };
  if (!userId) return { ok: false as const, reason: "no_consent" as const };
  const consents = await currentConsents(userId, db);
  return consentCovers(consents[category as ConsentKind], 1) ? { ok: true as const } : { ok: false as const, reason: "no_consent" as const };
}

export async function queueEmail(
  input: { userId: string | null; to: string; template: string; variables: Record<string, unknown>; dedupeKey?: string; broadcastId?: string },
  db: Db = getPool(),
): Promise<QueueResult> {
  const template = getTemplate(input.template);
  if (!template) throw new Error(`No email template "${input.template}".`);
  const category = template.meta.category;
  const allowed = await mayEmail(db, input.userId, input.to, category);
  if (!allowed.ok) return { queued: false, reason: allowed.reason };
  const result = await db.query<{ id: string }>(
    `INSERT INTO email_outbox (user_id, to_email, template, category, variables, dedupe_key, broadcast_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id`,
    [input.userId, input.to.toLowerCase(), input.template, category, JSON.stringify(input.variables), input.dedupeKey ?? null, input.broadcastId ?? null],
  );
  return result.rows[0] ? { queued: true, id: result.rows[0].id } : { queued: false, reason: "duplicate" };
}

type OutboxRow = {
  id: string;
  user_id: string | null;
  to_email: string;
  template: string;
  category: string;
  variables: Record<string, unknown>;
  attempts: number;
};

/** The message for one outbox row, with unsubscribe links when the category needs them. */
export function composeMessage(row: Pick<OutboxRow, "user_id" | "to_email" | "template" | "category" | "variables">): EmailMessage {
  const needsUnsubscribe = row.category !== "transactional";
  if (needsUnsubscribe && !row.user_id) throw new Error("Non-essential email needs a user to unsubscribe.");
  const category = row.category as UnsubscribeCategory;
  // Features pass in-app paths ("/strategies"); emails need full addresses.
  const site = siteUrl();
  const variables = Object.fromEntries(
    Object.entries(row.variables).map(([name, value]) =>
      name.endsWith("Url") && typeof value === "string" && value.startsWith("/") ? [name, `${site}${value}`] : [name, value],
    ),
  );
  const rendered = renderEmail(row.template, variables, {
    brandName: BRAND_NAME,
    siteUrl: site,
    recipientEmail: row.to_email,
    preferencesUrl: preferencesUrl(),
    unsubscribeUrl: needsUnsubscribe ? unsubscribePageUrl(row.user_id!, category) : null,
  });
  return {
    to: row.to_email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    headers: needsUnsubscribe
      ? {
          // RFC 8058: mail apps show an Unsubscribe button that POSTs here.
          "List-Unsubscribe": `<${oneClickUnsubscribeUrl(row.user_id!, category)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
      : undefined,
  };
}

/** Minutes to wait before retry n (1, 2, 4, 8 …). */
export const retryDelayMinutes = (attempts: number) => 2 ** Math.max(0, attempts - 1);

export async function sendQueuedEmails({
  db,
  now = new Date(),
  send = (message: EmailMessage) => sendEmail(message),
}: {
  db: Db;
  now?: Date;
  send?: (message: EmailMessage) => Promise<{ delivered: boolean; providerId?: string }>;
}) {
  // Rows a crashed run left mid-send go back in the queue. A provider may
  // already have accepted one, which is why sending is the last step per row.
  await db.query(
    "UPDATE email_outbox SET status = 'queued' WHERE status = 'sending' AND next_attempt_at < $1::timestamptz - interval '10 minutes'",
    [now],
  );
  // Claim a batch; SKIP LOCKED lets a second worker take different rows.
  const claimed = await db.query<OutboxRow>(
    `UPDATE email_outbox SET status = 'sending', attempts = attempts + 1, next_attempt_at = $1
      WHERE id IN (
        SELECT id FROM email_outbox
         WHERE status = 'queued' AND next_attempt_at <= $1
         ORDER BY next_attempt_at
         LIMIT ${BATCH}
         FOR UPDATE SKIP LOCKED)
      RETURNING id, user_id, to_email, template, category, variables, attempts`,
    [now],
  );
  const summary = { sent: 0, skipped: 0, retried: 0, failed: 0 };
  for (const row of claimed.rows) {
    const allowed = await mayEmail(db, row.user_id, row.to_email, row.category);
    if (!allowed.ok) {
      await db.query("UPDATE email_outbox SET status = 'skipped', last_error = $2 WHERE id = $1", [row.id, `No longer allowed: ${allowed.reason}`]);
      summary.skipped += 1;
      continue;
    }
    try {
      const result = await send(composeMessage(row));
      await db.query("UPDATE email_outbox SET status = 'sent', sent_at = $2, provider_id = $3, last_error = NULL WHERE id = $1", [row.id, now, result.providerId ?? null]);
      summary.sent += 1;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      if (row.attempts >= MAX_ATTEMPTS) {
        await db.query("UPDATE email_outbox SET status = 'failed', last_error = $2 WHERE id = $1", [row.id, message]);
        summary.failed += 1;
      } else {
        await db.query(
          "UPDATE email_outbox SET status = 'queued', last_error = $2, next_attempt_at = $3::timestamptz + ($4 * interval '1 minute') WHERE id = $1",
          [row.id, message, now, retryDelayMinutes(row.attempts)],
        );
        summary.retried += 1;
      }
    }
  }
  return summary;
}
