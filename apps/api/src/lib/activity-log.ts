// The account's trading activity as one chronological record: every order
// step (created, approved, rejected, placed, filled, closed, failed, expired),
// the kill switch, and every change to a running strategy (started, paused,
// resumed, stopped, rules published, markets or mode changed). For the
// person's own records, tax, or a review with an adviser or a prop firm.

import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

export const ACTIVITY_COLUMNS = ["time", "source", "action", "strategy", "account", "symbol", "direction", "detail"] as const;
export const ACTIVITY_MAX_ROWS = 50_000;

export type ActivityRow = Record<(typeof ACTIVITY_COLUMNS)[number], string | null>;

export async function activityLog(userId: string, range: { from: Date; to: Date }, db: Db = getPool()) {
  const result = await db.query<{ time: Date } & Omit<ActivityRow, "time">>(
    `SELECT * FROM (
       SELECT a.created_at AS time, 'order'::text AS source, a.action, d.name AS strategy, c.label AS account,
              o.symbol, o.direction, left(a.detail::text, 1000) AS detail
         FROM execution_audit_log AS a
         LEFT JOIN order_intents AS o ON o.id = a.intent_id
         LEFT JOIN strategy_deployments AS d ON d.id = o.deployment_id
         LEFT JOIN broker_connections AS c ON c.id = a.connection_id
        WHERE a.user_id = $1 AND a.created_at >= $2 AND a.created_at < $3
       UNION ALL
       SELECT e.created_at, 'strategy', e.kind, d.name, NULL, NULL, NULL, left(e.detail::text, 1000)
         FROM deployment_events AS e
         JOIN strategy_deployments AS d ON d.id = e.deployment_id
        WHERE e.user_id = $1 AND e.created_at >= $2 AND e.created_at < $3
     ) AS log ORDER BY time, source, action LIMIT $4`,
    [userId, range.from, range.to, ACTIVITY_MAX_ROWS + 1],
  );
  const truncated = result.rows.length > ACTIVITY_MAX_ROWS;
  const rows: ActivityRow[] = result.rows.slice(0, ACTIVITY_MAX_ROWS).map((row) => ({ ...row, time: row.time.toISOString() }));
  return { rows, truncated };
}
