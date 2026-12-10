// In-app notifications (the bell), notification preferences, and the one
// function features call to tell a user something: notify().
//
// Delivery rules:
//   - In-app: on by default per category; users can turn a category off.
//   - Email: only with consent for that category (consent_records), except
//     transactional email (security, account), which is always sent.

import type { PoolClient } from "pg";
import { LEGAL_CHANGES, LEGAL_UPDATED, PRIVACY_VERSION, TERMS_VERSION } from "@trademind/shared/brand";
import { consentCovers, currentConsents, recordConsent, type ConsentEvidence, type ConsentKind } from "../consent/store";
import { getPool } from "../market-data-store";
import { queueEmail } from "./outbox";
import { siteUrl } from "../email";
import { queueTelegram } from "../telegram/send";
import type { InlineButton } from "../telegram/config";

type Db = Pick<PoolClient, "query">;

/** Categories a user controls, in the order Settings shows them. */
export const NOTIFICATION_CATEGORIES = [
  { id: "trade_alerts", label: "Signals and trades", description: "New signals, paper trades opened and closed, approvals.", emailConsent: "trade_alerts" },
  { id: "account", label: "Account and security", description: "Sign-ins, security changes, paused strategies. Always emailed.", emailConsent: null },
  { id: "community_digest", label: "Community", description: "Mentions, connection requests and a digest of your channels.", emailConsent: "community_digest" },
  { id: "product_updates", label: "Product updates", description: "Community announcements, new features and your weekly summary.", emailConsent: "product_updates" },
  { id: "marketing", label: "Offers", description: "Occasional promotions and discounts.", emailConsent: "marketing" },
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["id"];

export type NotifyInput = {
  category: NotificationCategory;
  title: string;
  body?: string;
  /** An in-app path such as /strategies. */
  link?: string;
  /** Collapses repeats of the same event, in-app and by email. */
  dedupeKey?: string;
  /**
   * Group repeats under `dedupeKey` into one bell item instead of ignoring
   * them: while the item is unread its count goes up and `groupTitle(count)`
   * replaces the title; once read or cleared, the next event starts it again.
   */
  group?: { title: (count: number) => string };
  email?: { template: string; variables: Record<string, unknown> };
  /** Buttons on the Telegram message (Pro users with Telegram linked), or false to keep it off Telegram. */
  telegram?: { buttons?: InlineButton[] } | false;
};

/** The notification as a plain Telegram message, with a link back to the app. */
export function telegramText(input: Pick<NotifyInput, "title" | "body" | "link">) {
  let link = "";
  if (input.link) {
    try {
      link = `\n${siteUrl()}${input.link}`;
    } catch {
      link = "";
    }
  }
  return `${input.title}${input.body ? `\n${input.body}` : ""}${link}`;
}

/**
 * One bell item per group key. A new event bumps an unread item's count and
 * moves it to the top; a read or cleared item is started again at 1.
 */
async function notifyGrouped(userId: string, input: NotifyInput & { dedupeKey: string; group: { title: (count: number) => string } }, db: Db) {
  // One statement decides the new count, so two events at the same moment
  // cannot both read N and both write N + 1.
  const upserted = await db.query<{ id: string; group_count: number }>(
    `INSERT INTO notifications (user_id, category, title, body, link, dedupe_key, group_count)
     VALUES ($1, $2, $3, $4, $5, $6, 1)
     ON CONFLICT (user_id, dedupe_key) DO UPDATE SET
       group_count = CASE WHEN notifications.read_at IS NULL AND notifications.cleared_at IS NULL THEN notifications.group_count + 1 ELSE 1 END,
       body = EXCLUDED.body, link = EXCLUDED.link, created_at = now(), read_at = NULL, cleared_at = NULL
     RETURNING id, group_count`,
    [userId, input.category, input.group.title(1).slice(0, 160), (input.body ?? "").slice(0, 1000), input.link ?? null, input.dedupeKey],
  );
  const row = upserted.rows[0];
  if (!row) return;
  // The title follows the count (also back to the single-item title after a
  // reset to 1); only the request holding the newest count writes it.
  await db.query("UPDATE notifications SET title = $2 WHERE id = $1 AND group_count = $3", [row.id, input.group.title(row.group_count).slice(0, 160), row.group_count]);
}

/** Marks a user's unread notifications that point at `link` as read (e.g. when they open that page). */
export async function markNotificationsReadForLink(userId: string, link: string, db: Db = getPool()) {
  await db.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND link = $2 AND read_at IS NULL", [userId, link]);
}

/** Tells a user something, in-app and (where allowed) by email. Never throws for delivery problems. */
export async function notify(userId: string, input: NotifyInput, db: Db = getPool()) {
  const preference = await db.query<{ in_app: boolean }>(
    "SELECT in_app FROM notification_preferences WHERE user_id = $1 AND category = $2",
    [userId, input.category],
  );
  const inApp = preference.rows[0]?.in_app ?? true;
  if (inApp && input.group && input.dedupeKey) {
    await notifyGrouped(userId, input as NotifyInput & { dedupeKey: string; group: { title: (count: number) => string } }, db);
  } else if (inApp) {
    await db.query(
      `INSERT INTO notifications (user_id, category, title, body, link, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
      [userId, input.category, input.title.slice(0, 160), (input.body ?? "").slice(0, 1000), input.link ?? null, input.dedupeKey ?? null],
    );
  }
  if (input.email) {
    const user = await db.query<{ email: string }>("SELECT email FROM auth_users WHERE id = $1 AND is_active = true", [userId]);
    if (user.rows[0]) {
      await queueEmail(
        {
          userId,
          to: user.rows[0].email,
          template: input.email.template,
          variables: input.email.variables,
          dedupeKey: input.dedupeKey ? `${input.email.template}:${input.dedupeKey}` : undefined,
        },
        db,
      );
    }
  }
  if (input.telegram !== false) {
    await queueTelegram(
      userId,
      input.category,
      { text: telegramText(input), buttons: input.telegram?.buttons ?? null, dedupeKey: input.dedupeKey ?? null },
      db,
    );
  }
}

export type NotificationItem = { id: string; category: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string };

export async function listNotifications(userId: string, db: Db = getPool()) {
  const [items, unread] = await Promise.all([
    db.query<{ id: string; category: string; title: string; body: string; link: string | null; read_at: Date | null; created_at: Date }>(
      `SELECT id, category, title, body, link, read_at, created_at FROM notifications
        WHERE user_id = $1 AND cleared_at IS NULL ORDER BY created_at DESC LIMIT 30`,
      [userId],
    ),
    db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL AND cleared_at IS NULL", [userId]),
  ]);
  return {
    unread: Number(unread.rows[0]?.count ?? 0),
    items: items.rows.map((row): NotificationItem => ({
      id: row.id,
      category: row.category,
      title: row.title,
      body: row.body,
      link: row.link,
      readAt: row.read_at?.toISOString() ?? null,
      createdAt: row.created_at.toISOString(),
    })),
  };
}

export async function markNotificationsRead(userId: string, ids: string[] | "all", db: Db = getPool()) {
  if (ids === "all") {
    await db.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [userId]);
  } else if (ids.length > 0) {
    await db.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL", [userId, ids]);
  }
}

/** Hides every notification from the bell; clearing also marks them read. */
export async function clearNotifications(userId: string, db: Db = getPool()) {
  await db.query(
    "UPDATE notifications SET cleared_at = now(), read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND cleared_at IS NULL",
    [userId],
  );
}

// ------------------------------------------------------------- preferences

export type PreferenceView = {
  id: NotificationCategory;
  label: string;
  description: string;
  inApp: boolean;
  email: boolean;
  emailLocked: boolean;
  /** Sent to Telegram when linked (Pro); null for categories that never go there. */
  telegram: boolean | null;
};

const TELEGRAM_CATEGORY_IDS = new Set<string>(["trade_alerts", "account", "product_updates"]);

export async function getPreferences(userId: string, db: Db = getPool()) {
  const [rows, consents] = await Promise.all([
    db.query<{ category: string; in_app: boolean; telegram: boolean }>("SELECT category, in_app, telegram FROM notification_preferences WHERE user_id = $1", [userId]),
    currentConsents(userId, db),
  ]);
  const inApp = new Map(rows.rows.map((row) => [row.category, row.in_app]));
  const telegram = new Map(rows.rows.map((row) => [row.category, row.telegram]));
  const preferences: PreferenceView[] = NOTIFICATION_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    description: category.description,
    inApp: inApp.get(category.id) ?? true,
    email: category.emailConsent ? consentCovers(consents[category.emailConsent as ConsentKind], 1) : true,
    emailLocked: category.emailConsent === null,
    telegram: TELEGRAM_CATEGORY_IDS.has(category.id) ? telegram.get(category.id) ?? true : null,
  }));
  return {
    preferences,
    analytics: consentCovers(consents.behaviour_analytics, 1),
  };
}

export async function setPreference(
  userId: string,
  change: { category: NotificationCategory; inApp?: boolean; email?: boolean; telegram?: boolean },
  evidence: ConsentEvidence,
  db: Db = getPool(),
) {
  const category = NOTIFICATION_CATEGORIES.find((item) => item.id === change.category);
  if (!category) throw new Error("Unknown notification category.");
  if (change.inApp !== undefined) {
    await db.query(
      `INSERT INTO notification_preferences (user_id, category, in_app) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, category) DO UPDATE SET in_app = EXCLUDED.in_app, updated_at = now()`,
      [userId, change.category, change.inApp],
    );
  }
  if (change.telegram !== undefined && TELEGRAM_CATEGORY_IDS.has(change.category)) {
    await db.query(
      `INSERT INTO notification_preferences (user_id, category, telegram) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, category) DO UPDATE SET telegram = EXCLUDED.telegram, updated_at = now()`,
      [userId, change.category, change.telegram],
    );
  }
  if (change.email !== undefined && category.emailConsent) {
    await recordConsent(userId, category.emailConsent as ConsentKind, { version: 1, granted: change.email }, evidence, db);
    // Opting back in lifts a blanket unsubscribe, but never a bounce or complaint.
    if (change.email) {
      await db.query(
        "DELETE FROM email_suppressions WHERE reason = 'unsubscribe_all' AND email = (SELECT email FROM auth_users WHERE id = $1)",
        [userId],
      );
    }
  }
}

// ---------------------------------------------------------------- terms

export type TermsStatus = {
  needsReconsent: boolean;
  termsVersion: number;
  privacyVersion: number;
  acceptedTerms: number;
  acceptedPrivacy: number;
  changes: (typeof LEGAL_CHANGES)[number][];
};

/** The date of the first published Terms and Privacy Policy (version 1). */
export const FIRST_LEGAL_TEXT_DATE = "3 November 2026";

/**
 * Which versions of the Terms and Privacy Policy the user has accepted.
 * Accounts that agreed before versions were numbered stored the date of the
 * text they saw; that date counts as version 1.
 */
export async function termsStatus(userId: string, db: Db = getPool()): Promise<TermsStatus> {
  const [consents, legacy] = await Promise.all([
    currentConsents(userId, db),
    db.query<{ terms_version: string | null; privacy_version: string | null }>(
      "SELECT terms_version, privacy_version FROM auth_users WHERE id = $1",
      [userId],
    ),
  ]);
  // The first published text was dated this; it stays version 1 whatever LEGAL_UPDATED now says.
  const legacyVersion = (value: string | null | undefined) => (value === FIRST_LEGAL_TEXT_DATE ? 1 : 0);
  const accepted = (kind: "terms" | "privacy", fallback: string | null | undefined) => {
    const state = consents[kind];
    return state?.granted ? Number(state.version) || 0 : legacyVersion(fallback);
  };
  const acceptedTerms = accepted("terms", legacy.rows[0]?.terms_version);
  const acceptedPrivacy = accepted("privacy", legacy.rows[0]?.privacy_version);
  return {
    needsReconsent: acceptedTerms < TERMS_VERSION || acceptedPrivacy < PRIVACY_VERSION,
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
    acceptedTerms,
    acceptedPrivacy,
    // What changed since the versions they accepted.
    changes: LEGAL_CHANGES.filter((change) => change.termsVersion > acceptedTerms || change.privacyVersion > acceptedPrivacy),
  };
}

export async function acceptCurrentTerms(userId: string, evidence: ConsentEvidence, db: Db = getPool()) {
  await recordConsent(userId, "terms", { version: TERMS_VERSION, granted: true }, evidence, db);
  await recordConsent(userId, "privacy", { version: PRIVACY_VERSION, granted: true }, evidence, db);
}
