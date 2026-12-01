// Consents (risk warnings, marketing email, terms) and the country of
// residence. Consents are append-only: each change is a new row, and the
// latest row of a kind is the current answer. See migration 014.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export const CONSENT_KINDS = [
  "terms",
  "privacy",
  "product_updates",
  "marketing",
  "trade_alerts",
  "community_digest",
  "live_trading",
  "cfd_risk",
  "behaviour_analytics",
] as const;

export type ConsentKind = (typeof CONSENT_KINDS)[number];

export function isConsentKind(value: unknown): value is ConsentKind {
  return typeof value === "string" && (CONSENT_KINDS as readonly string[]).includes(value);
}

export type ConsentEvidence = { source: string; ip?: string | null; userAgent?: string | null };

export async function recordConsent(
  userId: string,
  kind: ConsentKind,
  { version, granted }: { version: string | number; granted: boolean },
  evidence: ConsentEvidence,
  db: Db = getPool(),
) {
  await db.query(
    `INSERT INTO consent_records (user_id, kind, version, granted, source, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userId, kind, String(version), granted, evidence.source, evidence.ip ?? null, evidence.userAgent?.slice(0, 300) ?? null],
  );
}

export type ConsentState = { granted: boolean; version: string; at: Date };

/** The current answer for each kind the user has ever answered. */
export async function currentConsents(userId: string, db: Db = getPool()): Promise<Partial<Record<ConsentKind, ConsentState>>> {
  const result = await db.query<{ kind: ConsentKind; granted: boolean; version: string; created_at: Date }>(
    `SELECT DISTINCT ON (kind) kind, granted, version, created_at
       FROM consent_records
      WHERE user_id = $1
      ORDER BY kind, created_at DESC, id DESC`,
    [userId],
  );
  return Object.fromEntries(
    result.rows.map((row) => [row.kind, { granted: row.granted, version: row.version, at: row.created_at }]),
  );
}

/** True when the latest answer is a yes to at least `minimumVersion`. */
export function consentCovers(state: ConsentState | undefined, minimumVersion: number) {
  return Boolean(state?.granted) && Number(state?.version) >= minimumVersion;
}

export async function getCountry(userId: string, db: Db = getPool()): Promise<string | null> {
  const result = await db.query<{ country: string | null }>("SELECT country FROM auth_users WHERE id = $1", [userId]);
  return result.rows[0]?.country ?? null;
}

export async function setCountry(userId: string, country: string | null, db: Db = getPool()) {
  if (country !== null && !/^[A-Z]{2}$/.test(country)) throw new Error("Country must be a two-letter ISO code.");
  await db.query("UPDATE auth_users SET country = $2 WHERE id = $1", [userId, country]);
}
