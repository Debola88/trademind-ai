import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

// Verified, shareable test reports (see migration 038).

type Db = Pick<PoolClient, "query">;

/** Most links a person can have switched on at once, and new ones in a day. */
export const MAX_ACTIVE_SHARES = 25;
export const MAX_SHARES_PER_DAY = 10;

export type SharedReportSnapshot = {
  /** Numbers from the server's own re-run of the test. */
  summary: {
    trades: number | null;
    winRatePct: number | null;
    avgR: number | null;
    ciLowR: number | null;
    ciHighR: number | null;
    profitFactor: number | null;
    gatePassed: boolean | null;
    testedAt: string;
  };
  /** The go-live checks, as the server's re-run produced them. */
  checks: Array<{ label: string; passed: boolean; actual: string }>;
  curve: Array<{ trade: number; time: string; total: number }>;
  /** What the test charged, in words, so the result is read against its costs. */
  costsNote: string;
};

export type SharedReportRow = {
  id: string;
  token: string;
  strategyName: string;
  pairs: string[];
  testDays: number;
  snapshot: SharedReportSnapshot;
  views: number;
  createdAt: string;
  revokedAt: string | null;
};

type DbRow = {
  id: string; token: string; strategy_name: string; pairs: string[]; test_days: number;
  snapshot: SharedReportSnapshot; views: number; created_at: Date; revoked_at: Date | null;
};

const toRow = (row: DbRow): SharedReportRow => ({
  id: row.id,
  token: row.token,
  strategyName: row.strategy_name,
  pairs: row.pairs,
  testDays: row.test_days,
  snapshot: row.snapshot,
  views: row.views,
  createdAt: row.created_at.toISOString(),
  revokedAt: row.revoked_at ? row.revoked_at.toISOString() : null,
});

export class ShareLimitError extends Error {}

export async function createSharedReport(
  userId: string,
  input: { runId: string; strategyName: string; pairs: string[]; testDays: number; snapshot: SharedReportSnapshot },
  db: Db = getPool(),
): Promise<SharedReportRow> {
  const counts = await db.query<{ active: string; today: string }>(
    `SELECT COUNT(*) FILTER (WHERE revoked_at IS NULL)::text AS active,
            COUNT(*) FILTER (WHERE created_at > now() - interval '1 day')::text AS today
       FROM shared_reports WHERE user_id = $1`,
    [userId],
  );
  if (Number(counts.rows[0]?.active ?? 0) >= MAX_ACTIVE_SHARES) {
    throw new ShareLimitError(`You have ${MAX_ACTIVE_SHARES} shared reports switched on. Switch one off to share another.`);
  }
  if (Number(counts.rows[0]?.today ?? 0) >= MAX_SHARES_PER_DAY) {
    throw new ShareLimitError(`You can share ${MAX_SHARES_PER_DAY} reports a day. Try again tomorrow.`);
  }
  const token = randomBytes(18).toString("base64url");
  const result = await db.query<DbRow>(
    `INSERT INTO shared_reports (token, user_id, run_id, strategy_name, pairs, test_days, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING id, token, strategy_name, pairs, test_days, snapshot, views, created_at, revoked_at`,
    [token, userId, input.runId, input.strategyName.slice(0, 120), input.pairs, input.testDays, JSON.stringify(input.snapshot)],
  );
  return toRow(result.rows[0]);
}

export async function listSharedReports(userId: string, db: Db = getPool()): Promise<SharedReportRow[]> {
  const result = await db.query<DbRow>(
    `SELECT id, token, strategy_name, pairs, test_days, snapshot, views, created_at, revoked_at
       FROM shared_reports WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows.map(toRow);
}

export async function revokeSharedReport(userId: string, id: string, db: Db = getPool()) {
  const result = await db.query("UPDATE shared_reports SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL", [id, userId]);
  return (result.rowCount ?? 0) > 0;
}

/** A switched-on report by its link token; counts the view. */
export async function openSharedReport(token: string, db: Db = getPool()): Promise<SharedReportRow | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const result = await db.query<DbRow>(
    `UPDATE shared_reports SET views = views + 1 WHERE token = $1 AND revoked_at IS NULL
     RETURNING id, token, strategy_name, pairs, test_days, snapshot, views, created_at, revoked_at`,
    [token],
  );
  return result.rows[0] ? toRow(result.rows[0]) : null;
}
