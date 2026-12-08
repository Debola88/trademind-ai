// Platform-wide switches (platform_settings). Today: pausing all broker
// trading at once, for incidents. Read by the execution service before any
// order is created or sent.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export type BrokerPause = { paused: boolean; reason: string | null; since: string | null; by: string | null };

/** Whether broker trading is paused platform-wide. Missing table or row means not paused. */
export async function brokerTradingPause(db: Db = getPool()): Promise<BrokerPause> {
  const result = await db
    .query<{ value: { paused?: boolean; reason?: string }; updated_at: Date; email: string | null }>(
      `SELECT s.value, s.updated_at, u.email FROM platform_settings AS s LEFT JOIN auth_users AS u ON u.id = s.updated_by
        WHERE s.key = 'broker_execution_paused'`,
    )
    .catch(() => ({ rows: [] as Array<{ value: { paused?: boolean; reason?: string }; updated_at: Date; email: string | null }> }));
  const row = result.rows[0];
  if (!row?.value?.paused) return { paused: false, reason: null, since: null, by: null };
  return { paused: true, reason: row.value.reason ?? null, since: row.updated_at.toISOString(), by: row.email };
}

export async function setBrokerTradingPause(paused: boolean, reason: string | null, by: string, db: Db = getPool()) {
  await db.query(
    `INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ('broker_execution_paused', $1::jsonb, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [JSON.stringify({ paused, reason: paused ? (reason?.slice(0, 300) || null) : null }), by],
  );
  return brokerTradingPause(db);
}
