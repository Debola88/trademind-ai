// The weekly summary: for each user who closed at least one trade last week
// (Monday to Monday, UTC), one notification and, with product-update consent,
// the weekly-summary email. Safe to run often: each user gets one per week.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { notify } from "./notifications";

type Db = Pick<PoolClient, "query">;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last full Monday-to-Monday week (UTC) before `now`. */
export function lastFullWeek(now: Date): { start: Date; end: Date } {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  const end = new Date(midnight - daysSinceMonday * DAY_MS);
  return { start: new Date(end.getTime() - 7 * DAY_MS), end };
}

/** "+$210.00", "−€95.40": the sign is always shown, so colour is never needed to read it. */
export function signedAmount(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(Math.abs(amount));
  return amount > 0 ? `+${formatted}` : amount < 0 ? `−${formatted}` : formatted;
}

export type WeeklyRow = { userId: string; deploymentId: string; name: string; currency: string; trades: number; pnl: number };

/** Each strategy's closed paper and broker trades in the week, per currency. */
async function weeklyRows(db: Db, start: Date, end: Date): Promise<WeeklyRow[]> {
  const result = await db.query<{ user_id: string; deployment_id: string; name: string; currency: string; trades: string; pnl: string | null }>(
    `SELECT d.user_id, d.id AS deployment_id, d.name, 'USD' AS currency, COUNT(*)::text AS trades, SUM(t.pnl_usd)::text AS pnl
       FROM paper_trades AS t JOIN strategy_deployments AS d ON d.id = t.deployment_id
      WHERE t.status = 'CLOSED' AND t.closed_at >= $1 AND t.closed_at < $2
      GROUP BY d.user_id, d.id, d.name
     UNION ALL
     SELECT d.user_id, d.id, d.name, o.account_currency, COUNT(*)::text, SUM(o.realized_pnl)::text
       FROM order_intents AS o JOIN strategy_deployments AS d ON d.id = o.deployment_id
      WHERE o.state = 'closed' AND o.closed_at >= $1 AND o.closed_at < $2
      GROUP BY d.user_id, d.id, d.name, o.account_currency`,
    [start, end],
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    deploymentId: row.deployment_id,
    name: row.name,
    currency: row.currency,
    trades: Number(row.trades),
    pnl: Number(row.pnl ?? 0),
  }));
}

/** The email's rows and totals for one user. Totals are per currency, never mixed. */
export function summarise(rows: WeeklyRow[]) {
  const byCurrency = new Map<string, number>();
  for (const row of rows) byCurrency.set(row.currency, (byCurrency.get(row.currency) ?? 0) + row.pnl);
  return {
    rows: rows.map((row) => ({ name: row.name, trades: row.trades, pnl: signedAmount(row.pnl, row.currency), up: row.pnl > 0, down: row.pnl < 0 })),
    totals: {
      trades: rows.reduce((sum, row) => sum + row.trades, 0),
      pnl: [...byCurrency].map(([currency, pnl]) => signedAmount(pnl, currency)).join(" · "),
    },
  };
}

export async function sendWeeklySummaries({ db = getPool(), now = new Date() }: { db?: Db; now?: Date } = {}) {
  const { start, end } = lastFullWeek(now);
  const rows = await weeklyRows(db, start, end);
  const byUser = new Map<string, WeeklyRow[]>();
  for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);

  const week = start.toISOString().slice(0, 10);
  for (const [userId, userRows] of byUser) {
    const summary = summarise(userRows);
    await notify(
      userId,
      {
        category: "product_updates",
        title: "Your week in review",
        body: `${summary.totals.trades} closed trade${summary.totals.trades === 1 ? "" : "s"} across ${userRows.length === 1 ? "1 strategy" : `${new Set(userRows.map((row) => row.deploymentId)).size} strategies`}: ${summary.totals.pnl}.`,
        link: "/strategies",
        dedupeKey: `weekly-summary:${week}`,
        email: { template: "weekly-summary", variables: { ...summary, strategiesUrl: "/strategies" } },
      },
      db,
    );
  }
  return { week, users: byUser.size };
}
