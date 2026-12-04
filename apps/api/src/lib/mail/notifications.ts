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

type Db = Pick<PoolClient, "query">;

/** Categories a user controls, in the order Settings shows them. */
export const NOTIFICATION_CATEGORIES = [
  { id: "trade_alerts", label: "Signals and trades", description: "New signals, paper trades opened and closed, approvals.", emailConsent: "trade_alerts" },
  { id: "account", label: "Account and security", description: "Sign-ins, security changes, paused strategies. Always emailed.", emailConsent: null },
  { id: "community_digest", label: "Community", description: "Mentions, connection requests and a digest of your channels.", emailConsent: "community_digest" },
  { id: "product_updates", label: "Product updates", description: "New features and your weekly summary.", emailConsent: "product_updates" },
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
  email?: { template: string; variables: Record<string, unknown> };
};

/** Tells a user something, in-app and (where allowed) by email. Never throws for delivery problems. */
export async function notify(userId: string, input: NotifyInput, db: Db = getPool()) {
  const preference = await db.query<{ in_app: boolean }>(
    "SELECT in_app FROM notification_preferences WHERE user_id = $1 AND category = $2",
    [userId, input.category],
  );
  const inApp = preference.rows[0]?.in_app ?? true;
  if (inApp) {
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

export type PreferenceView = { id: NotificationCategory; label: string; description: string; inApp: boolean; email: boolean; emailLocked: boolean };

export async function getPreferences(userId: string, db: Db = getPool()) {
  const [rows, consents] = await Promise.all([
    db.query<{ category: string; in_app: boolean }>("SELECT category, in_app FROM notification_preferences WHERE user_id = $1", [userId]),
    currentConsents(userId, db),
  ]);
  const inApp = new Map(rows.rows.map((row) => [row.category, row.in_app]));
  const preferences: PreferenceView[] = NOTIFICATION_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    description: category.description,
    inApp: inApp.get(category.id) ?? true,
    email: category.emailConsent ? consentCovers(consents[category.emailConsent as ConsentKind], 1) : true,
    emailLocked: category.emailConsent === null,
  }));
  return {
    preferences,
    analytics: consentCovers(consents.behaviour_analytics, 1),
  };
}

export async function setPreference(
  userId: string,
  change: { category: NotificationCategory; inApp?: boolean; email?: boolean },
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
  const legacyVersion = (value: string | null | undefined) => (value === LEGAL_UPDATED ? 1 : 0);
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
