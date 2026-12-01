// Unsubscribes, bounces and spam complaints.
//
// - An unsubscribe from one category withdraws that consent (a new consent
//   record), so the user can opt back in from Settings.
// - "Unsubscribe from all" withdraws every non-essential category and adds the
//   address to the suppression list.
// - Hard bounces and complaints reported by Resend suppress the address for
//   everything except transactional email (security and account notices).

import { createHmac, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { recordConsent, type ConsentEvidence, type ConsentKind } from "../consent/store";
import { getPool } from "../market-data-store";
import type { UnsubscribeCategory } from "./links";

type Db = Pick<PoolClient, "query">;

const EMAIL_KINDS: ConsentKind[] = ["trade_alerts", "product_updates", "marketing", "community_digest"];

export async function applyUnsubscribe(userId: string, category: UnsubscribeCategory, evidence: ConsentEvidence, db: Db = getPool()) {
  const kinds = category === "all" ? EMAIL_KINDS : [category as ConsentKind];
  for (const kind of kinds) await recordConsent(userId, kind, { version: 1, granted: false }, evidence, db);
  if (category === "all") {
    await db.query(
      `INSERT INTO email_suppressions (email, reason, detail)
       SELECT lower(email), 'unsubscribe_all', $2 FROM auth_users WHERE id = $1
       ON CONFLICT (email) DO NOTHING`,
      [userId, evidence.source],
    );
  }
  // Anything already queued for those categories is not sent.
  await db.query(
    `UPDATE email_outbox SET status = 'skipped', last_error = 'Unsubscribed'
      WHERE user_id = $1 AND status = 'queued' AND category = ANY($2::text[])`,
    [userId, kinds],
  );
}

export async function suppressEmail(email: string, reason: "bounce" | "complaint" | "manual", detail: string | null, db: Db = getPool()) {
  await db.query(
    `INSERT INTO email_suppressions (email, reason, detail) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason, detail = EXCLUDED.detail`,
    [email.toLowerCase(), reason, detail],
  );
}

/**
 * Verifies a Resend webhook (Resend signs with Svix): HMAC-SHA256 over
 * "id.timestamp.body" with the base64 secret after "whsec_", any v1 signature
 * may match, and the timestamp must be within five minutes.
 */
export function verifyResendWebhook(
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  secret: string,
  nowMs = Date.now(),
) {
  if (!headers.id || !headers.timestamp || !headers.signature) return false;
  const timestamp = Number(headers.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(nowMs / 1000 - timestamp) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${body}`).digest();
  return headers.signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const supplied = Buffer.from(value, "base64");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

/** Applies a verified Resend event. Returns what was done, for the response. */
export async function handleResendEvent(event: { type?: string; data?: { to?: string[] | string; bounce?: { type?: string } } }, db: Db = getPool()) {
  const recipients = Array.isArray(event.data?.to) ? event.data!.to : event.data?.to ? [event.data.to] : [];
  if (event.type === "email.complained") {
    for (const email of recipients) await suppressEmail(email, "complaint", "Marked as spam", db);
    return { suppressed: recipients.length };
  }
  // Only permanent bounces suppress; temporary ones ("Transient") may succeed later.
  if (event.type === "email.bounced" && (event.data?.bounce?.type ?? "Permanent") !== "Transient") {
    for (const email of recipients) await suppressEmail(email, "bounce", event.data?.bounce?.type ?? "bounce", db);
    return { suppressed: recipients.length };
  }
  return { suppressed: 0 };
}
