import type { AuthUser } from "@trademind/api/lib/auth";
import { recordConsent } from "@trademind/api/lib/consent/store";
import { BRAND_NAME, LEGAL_CHANGES } from "@trademind/shared/brand";
import { renderEmail, sampleVariables, TEMPLATE_IDS, getTemplate } from "@trademind/shared/email/templates";
import { getPool } from "@trademind/api/lib/market-data-store";
import { verifyUnsubscribeToken } from "@trademind/api/lib/mail/links";
import {
  acceptCurrentTerms,
  clearNotifications,
  getPreferences,
  listNotifications,
  markNotificationsRead,
  NOTIFICATION_CATEGORIES,
  setPreference,
  termsStatus,
  type NotificationCategory,
} from "@trademind/api/lib/mail/notifications";
import { queueEmail } from "@trademind/api/lib/mail/outbox";
import { applyUnsubscribe } from "@trademind/api/lib/mail/suppressions";
import { siteUrl } from "@trademind/api/lib/email";
import type { FlowResult } from "./account-flows";
import { paidSubscriptionSql } from "@trademind/api/lib/billing/entitlement";

// Notifications, email preferences, terms acceptance, unsubscribes and the
// admin email tools, as plain functions the routes call.

type Evidence = { ip: string; userAgent: string | null };

const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function notificationsFlow(user: AuthUser): Promise<FlowResult> {
  return { status: 200, body: await listNotifications(user.id) };
}

export async function markReadFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
  if (input.all === true) await markNotificationsRead(user.id, "all");
  else if (Array.isArray(input.ids) && input.ids.every((id) => typeof id === "string" && UUID.test(id))) {
    await markNotificationsRead(user.id, (input.ids as string[]).slice(0, 100));
  } else return { status: 400, body: { error: "Say which notifications to mark as read." } };
  return { status: 200, body: await listNotifications(user.id) };
}

export async function clearNotificationsFlow(user: AuthUser): Promise<FlowResult> {
  await clearNotifications(user.id);
  return { status: 200, body: await listNotifications(user.id) };
}

export async function preferencesFlow(user: AuthUser): Promise<FlowResult> {
  return { status: 200, body: await getPreferences(user.id) };
}

/** { category, inApp?, email? } or { analytics: boolean } */
export async function updatePreferencesFlow(user: AuthUser, body: unknown, evidence: Evidence): Promise<FlowResult> {
  const input = asObject(body);
  const consentEvidence = { source: "settings", ip: evidence.ip, userAgent: evidence.userAgent };
  if (typeof input.analytics === "boolean") {
    await recordConsent(user.id, "behaviour_analytics", { version: 1, granted: input.analytics }, consentEvidence);
    return preferencesFlow(user);
  }
  const category = NOTIFICATION_CATEGORIES.find((item) => item.id === input.category);
  if (!category) return { status: 400, body: { error: "Unknown notification category." } };
  const inApp = typeof input.inApp === "boolean" ? input.inApp : undefined;
  const email = typeof input.email === "boolean" ? input.email : undefined;
  const telegram = typeof input.telegram === "boolean" ? input.telegram : undefined;
  if (inApp === undefined && email === undefined && telegram === undefined) return { status: 400, body: { error: "Nothing to change." } };
  if (email === false && category.emailConsent === null) {
    return { status: 400, body: { error: "Account and security emails cannot be turned off." } };
  }
  await setPreference(user.id, { category: category.id as NotificationCategory, inApp, email, telegram }, consentEvidence);
  return preferencesFlow(user);
}

export async function termsFlow(user: AuthUser): Promise<FlowResult> {
  return { status: 200, body: await termsStatus(user.id) };
}

export async function acceptTermsFlow(user: AuthUser, body: unknown, evidence: Evidence): Promise<FlowResult> {
  const input = asObject(body);
  const status = await termsStatus(user.id);
  // The page must have shown the current versions; accepting stale ones is refused.
  if (input.termsVersion !== status.termsVersion || input.privacyVersion !== status.privacyVersion) {
    return { status: 409, body: { error: "The terms changed while this page was open. Reload to read the current version." } };
  }
  await acceptCurrentTerms(user.id, { source: "reconsent", ip: evidence.ip, userAgent: evidence.userAgent });
  return { status: 200, body: await termsStatus(user.id) };
}

/** Unsubscribe from a signed link; no sign-in needed (it is in the email). */
export async function unsubscribeFlow(token: string | null, evidence: Evidence): Promise<FlowResult> {
  const verified = token ? verifyUnsubscribeToken(token) : null;
  if (!verified) return { status: 400, body: { error: "This unsubscribe link is not valid. Manage your emails from Settings instead." } };
  await applyUnsubscribe(verified.userId, verified.category, { source: "unsubscribe-link", ip: evidence.ip, userAgent: evidence.userAgent });
  const label = verified.category === "all" ? "all non-essential emails" : NOTIFICATION_CATEGORIES.find((item) => item.id === verified.category)?.label.toLowerCase();
  return { status: 200, body: { success: true, category: verified.category, message: `You are unsubscribed from ${label}. Account and security emails will still reach you.` } };
}

// ----------------------------------------------------------------- admin

export function adminTemplatesFlow(): FlowResult {
  return {
    status: 200,
    body: {
      templates: TEMPLATE_IDS.map((id) => {
        const template = getTemplate(id)!;
        return { id, category: template.meta.category, description: template.meta.description, variables: template.meta.variables };
      }),
    },
  };
}

/** A template rendered with its sample data, exactly as a recipient would get it. */
export function adminPreviewFlow(user: AuthUser, id: string): FlowResult {
  if (!getTemplate(id)) return { status: 404, body: { error: "No such template." } };
  const rendered = renderEmail(id, sampleVariables(id), {
    brandName: BRAND_NAME,
    siteUrl: siteUrl(),
    recipientEmail: user.email,
    preferencesUrl: `${siteUrl()}/settings#notifications`,
    unsubscribeUrl: `${siteUrl()}/unsubscribe?token=preview`,
  });
  return { status: 200, body: rendered };
}

/** Queues a template to the admin's own address with sample data. */
export async function adminTestSendFlow(user: AuthUser, id: string): Promise<FlowResult> {
  if (!getTemplate(id)) return { status: 404, body: { error: "No such template." } };
  // Test sends follow the admin's own email choices, like any other email.
  const result = await queueEmail({ userId: user.id, to: user.email, template: id, variables: sampleVariables(id), dedupeKey: `test:${id}:${user.id}:${Date.now()}` });
  return result.queued
    ? { status: 200, body: { queued: true, message: `Queued to ${user.email}. It is sent on the next email run.` } }
    : { status: 409, body: { error: `Not queued: ${result.reason === "no_consent" ? "you have not opted in to this category in Settings" : result.reason}.` } };
}

const BROADCAST_TEMPLATES = new Set(["product-update", "marketing"]);

/** People who would receive a broadcast of this category right now. */
const AUDIENCE_SQL = `
  FROM auth_users AS u
 WHERE u.is_active = true AND u.email_verified_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM email_suppressions AS s WHERE s.email = lower(u.email))
   AND (SELECT c.granted FROM consent_records AS c
         WHERE c.user_id = u.id AND c.kind = $1
         ORDER BY c.created_at DESC, c.id DESC LIMIT 1) IS TRUE`;

/**
 * Optional narrowing of a broadcast's audience (always within those who
 * consented): plan, active in the last N days, country. Returns SQL that
 * continues AUDIENCE_SQL, numbered from `first`, and its parameters.
 */
export function segmentSql(segment: Record<string, unknown>, first: number): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const next = (value: unknown) => {
    params.push(value);
    return `$${first + params.length - 1}`;
  };
  // Pro means granted Pro, free Pro, a trial, or a paid subscription (paying never changes u.plan).
  const proSql = `(u.plan = 'pro' OR COALESCE(u.comp_pro_until > now(), false) OR COALESCE(u.trial_ends_at > now(), false) OR ${paidSubscriptionSql("u.id")})`;
  if (segment.plan === "pro") parts.push(proSql);
  if (segment.plan === "free") parts.push(`NOT ${proSql}`);
  const days = Number(segment.activeWithinDays);
  if (Number.isInteger(days) && days >= 1 && days <= 365) parts.push(`u.last_seen_at > now() - (${next(days)}::int * interval '1 day')`);
  if (typeof segment.country === "string" && /^[A-Z]{2}$/.test(segment.country)) parts.push(`u.country = ${next(segment.country)}`);
  return { sql: parts.length ? ` AND ${parts.join(" AND ")}` : "", params };
}

/** { template, variables, segment?: { plan?, activeWithinDays?, country? }, action: "preview" | "send" } */
export async function adminBroadcastFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
  const segment = asObject(input.segment);
  const templateId = String(input.template ?? "");
  if (!BROADCAST_TEMPLATES.has(templateId)) return { status: 400, body: { error: "Broadcasts use the product-update or marketing template." } };
  const template = getTemplate(templateId)!;
  const variables = asObject(input.variables);
  // Rendering checks every required variable before anything is queued.
  let preview;
  try {
    preview = renderEmail(templateId, variables, {
      brandName: BRAND_NAME,
      siteUrl: siteUrl(),
      recipientEmail: user.email,
      preferencesUrl: `${siteUrl()}/settings#notifications`,
      unsubscribeUrl: `${siteUrl()}/unsubscribe?token=preview`,
    });
  } catch (error) {
    return { status: 400, body: { error: error instanceof Error ? error.message : "The email could not be rendered." } };
  }
  const pool = getPool();
  const countSegment = segmentSql(segment, 2);
  const audience = Number((await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count ${AUDIENCE_SQL}${countSegment.sql}`, [template.meta.category, ...countSegment.params])).rows[0]?.count ?? 0);
  if (input.action !== "send") return { status: 200, body: { audience, preview } };
  if (input.confirmAudience !== audience) {
    return { status: 409, body: { error: `The audience is now ${audience}. Check the count and confirm again.`, audience } };
  }

  const broadcast = await pool.query<{ id: string }>(
    `INSERT INTO email_broadcasts (created_by, template, category, variables, audience) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
    [user.id, templateId, template.meta.category, JSON.stringify(variables), audience],
  );
  const id = broadcast.rows[0].id;
  const sendSegment = segmentSql(segment, 5);
  // One statement queues every recipient; dedupe_key makes a double click harmless.
  const queued = await pool.query(
    `INSERT INTO email_outbox (user_id, to_email, template, category, variables, dedupe_key, broadcast_id)
     SELECT u.id, lower(u.email), $2, $1, $3::jsonb, 'broadcast:' || $4 || ':' || u.id, $4::uuid
     ${AUDIENCE_SQL}${sendSegment.sql}
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [template.meta.category, templateId, JSON.stringify(variables), id, ...sendSegment.params],
  );
  return { status: 200, body: { broadcastId: id, queued: queued.rowCount ?? 0 } };
}

/** Emails every active user that the terms changed (transactional, so no consent needed). */
export async function adminTermsNoticeFlow(): Promise<FlowResult> {
  const latest = LEGAL_CHANGES[0];
  const summaryText = latest.summary.map((line) => `- ${line}`).join("\n");
  const summaryHtml = `<ul>${latest.summary.map((line) => `<li>${line.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</li>`).join("")}</ul>`;
  const variables = { effectiveDate: latest.effectiveDate, summaryText, summaryHtml, reviewUrl: "/terms" };
  const queued = await getPool().query(
    `INSERT INTO email_outbox (user_id, to_email, template, category, variables, dedupe_key)
     SELECT id, lower(email), 'terms-updated', 'transactional', $1::jsonb, 'terms:' || $2 || ':' || id
       FROM auth_users WHERE is_active = true AND email_verified_at IS NOT NULL
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [JSON.stringify(variables), `${latest.termsVersion}-${latest.privacyVersion}`],
  );
  return { status: 200, body: { queued: queued.rowCount ?? 0 } };
}

/** Everyone who would get a team bell notification: active, confirmed, and not muted that category in-app. */
export const BELL_AUDIENCE_SQL = `
  FROM auth_users AS u
 WHERE u.is_active = true AND u.email_verified_at IS NOT NULL
   AND COALESCE((SELECT p.in_app FROM notification_preferences AS p WHERE p.user_id = u.id AND p.category = $1), true)`;

/**
 * { title, body?, link?, category: "product_updates"|"marketing", segment?, action: "preview"|"send", confirmAudience }
 * A notification in the bell from the team. In-app only, so it needs no email consent,
 * but people who turned that category off in-app do not get it.
 */
export async function adminBellFlow(_user: AuthUser, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
  const category = input.category === "marketing" ? "marketing" : "product_updates";
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const text = typeof input.body === "string" ? input.body.trim() : "";
  const link = typeof input.link === "string" && input.link.trim() ? input.link.trim() : null;
  if (!title || title.length > 160) return { status: 400, body: { error: "Write a title (up to 160 characters)." } };
  if (text.length > 1000) return { status: 400, body: { error: "Keep the message under 1,000 characters." } };
  if (link && !/^\/[^\s]*$/.test(link)) return { status: 400, body: { error: "The link must be a page in the app, starting with /." } };
  const segment = asObject(input.segment);
  const pool = getPool();
  const countSegment = segmentSql(segment, 2);
  const audience = Number((await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count ${BELL_AUDIENCE_SQL}${countSegment.sql}`, [category, ...countSegment.params])).rows[0]?.count ?? 0);
  if (input.action !== "send") return { status: 200, body: { audience } };
  if (input.confirmAudience !== audience) return { status: 409, body: { error: `The audience is now ${audience}. Check the count and confirm again.`, audience } };
  // One key for the whole send: a double click adds nothing (unique per user and key).
  const key = typeof input.sendId === "string" && /^[0-9a-f-]{36}$/i.test(input.sendId) ? input.sendId : crypto.randomUUID();
  const sendSegment = segmentSql(segment, 6);
  const sent = await pool.query(
    `INSERT INTO notifications (user_id, category, title, body, link, dedupe_key)
     SELECT u.id, $1, $2, $3, $4, 'team:' || $5 ${BELL_AUDIENCE_SQL}${sendSegment.sql}
     ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
    [category, title, text, link, key, ...sendSegment.params],
  );
  return { status: 200, body: { sent: sent.rowCount ?? 0, sendId: key } };
}

/**
 * The latest broadcasts with how delivery went: queued, sent, failed, and
 * addresses that bounced or marked it as spam after it was sent to them.
 */
export async function adminBroadcastHistoryFlow(): Promise<FlowResult> {
  const result = await getPool().query<{ id: string; template: string; title: string | null; audience: number; created_at: Date; by: string | null; queued: number; sent: number; failed: number; bounced: number; complained: number }>(
    `SELECT b.id, b.template, b.variables->>'title' AS title, b.audience, b.created_at, u.email AS by,
            COUNT(o.id) FILTER (WHERE o.status IN ('queued', 'sending'))::int AS queued,
            COUNT(o.id) FILTER (WHERE o.status = 'sent')::int AS sent,
            COUNT(o.id) FILTER (WHERE o.status = 'failed')::int AS failed,
            COUNT(o.id) FILTER (WHERE s.reason = 'bounce')::int AS bounced,
            COUNT(o.id) FILTER (WHERE s.reason = 'complaint')::int AS complained
       FROM email_broadcasts AS b
       LEFT JOIN auth_users AS u ON u.id = b.created_by
       LEFT JOIN email_outbox AS o ON o.broadcast_id = b.id
       LEFT JOIN email_suppressions AS s ON s.email = o.to_email AND o.sent_at IS NOT NULL AND s.created_at >= o.sent_at
      GROUP BY b.id, u.email
      ORDER BY b.created_at DESC LIMIT 20`,
  );
  return { status: 200, body: { broadcasts: result.rows.map((row) => ({ ...row, created_at: row.created_at.toISOString() })) } };
}
