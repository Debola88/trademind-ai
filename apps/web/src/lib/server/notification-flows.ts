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
  if (inApp === undefined && email === undefined) return { status: 400, body: { error: "Nothing to change." } };
  if (email === false && category.emailConsent === null) {
    return { status: 400, body: { error: "Account and security emails cannot be turned off." } };
  }
  await setPreference(user.id, { category: category.id as NotificationCategory, inApp, email }, consentEvidence);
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

/** { template, variables, action: "preview" | "send" } */
export async function adminBroadcastFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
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
  const audience = Number((await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count ${AUDIENCE_SQL}`, [template.meta.category])).rows[0]?.count ?? 0);
  if (input.action !== "send") return { status: 200, body: { audience, preview } };
  if (input.confirmAudience !== audience) {
    return { status: 409, body: { error: `The audience is now ${audience}. Check the count and confirm again.`, audience } };
  }

  const broadcast = await pool.query<{ id: string }>(
    `INSERT INTO email_broadcasts (created_by, template, category, variables, audience) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
    [user.id, templateId, template.meta.category, JSON.stringify(variables), audience],
  );
  const id = broadcast.rows[0].id;
  // One statement queues every recipient; dedupe_key makes a double click harmless.
  const queued = await pool.query(
    `INSERT INTO email_outbox (user_id, to_email, template, category, variables, dedupe_key, broadcast_id)
     SELECT u.id, lower(u.email), $2, $1, $3::jsonb, 'broadcast:' || $4 || ':' || u.id, $4::uuid
     ${AUDIENCE_SQL}
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [template.meta.category, templateId, JSON.stringify(variables), id],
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
