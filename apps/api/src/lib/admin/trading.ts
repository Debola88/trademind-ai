// Admin console: live trading across all users. Running strategies, broker
// orders (with how far fills were from the plan), connection health, kill
// switches, and why signals were skipped.

import type { PoolClient } from "pg";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { getEntitlements } from "../entitlements";
import { notify } from "../mail/notifications";
import { getPool } from "../market-data-store";
import { changeDeployment } from "../strategy-runner/deployments-store";
import { brokerTradingPause } from "./platform";
import { AdminError, PAGE_SIZE } from "./users";

type Db = Pick<PoolClient, "query">;

const DEPLOYMENT_SORTS: Record<string, string> = {
  created: "d.created_at",
  last_run: "d.last_run_at",
  owner: "COALESCE(u.username, u.email)",
  name: "lower(d.name)",
  status: "d.status",
  mode: "d.mode",
  trades: "trades",
};

export async function listAllDeployments(query: { q?: string | null; status?: string | null; mode?: string | null; sort?: string | null; dir?: string | null; page?: number }, db: Db = getPool()) {
  const sort = DEPLOYMENT_SORTS[query.sort ?? ""] ?? "d.created_at";
  const dir = query.dir === "asc" ? "ASC" : "DESC";
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const status = ["active", "paused", "stopped"].includes(query.status ?? "") ? query.status : null;
  const mode = ["signals", "paper", "broker"].includes(query.mode ?? "") ? query.mode : null;
  const search = query.q?.trim() ? `%${query.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const result = await db.query<{
    id: string; name: string; mode: string; status: string; instruments: string[]; paused_reason: string | null; created_at: Date; last_run_at: Date | null;
    user_id: string; email: string; username: string | null; strategy_id: string | null; trades: number; total: string;
  }>(
    `SELECT d.id, d.name, d.mode, d.status, d.instruments, d.paused_reason, d.created_at, d.last_run_at, d.strategy_id,
            u.id AS user_id, u.email, u.username,
            ((SELECT COUNT(*) FROM paper_trades AS p WHERE p.deployment_id = d.id) + (SELECT COUNT(*) FROM order_intents AS i WHERE i.deployment_id = d.id AND i.state IN ('open', 'closed')))::int AS trades,
            COUNT(*) OVER () AS total
       FROM strategy_deployments AS d JOIN auth_users AS u ON u.id = d.user_id
      WHERE ($1::text IS NULL OR d.status = $1) AND ($2::text IS NULL OR d.mode = $2)
        AND ($3::text IS NULL OR d.name ILIKE $3 OR u.email ILIKE $3 OR u.username ILIKE $3)
      ORDER BY ${sort} ${dir} NULLS LAST, d.id
      LIMIT ${PAGE_SIZE} OFFSET $4`,
    [status, mode, search, (page - 1) * PAGE_SIZE],
  );
  return {
    deployments: result.rows.map((row) => ({
      id: row.id, name: row.name, mode: row.mode, status: row.status, instruments: row.instruments, pausedReason: row.paused_reason,
      createdAt: row.created_at.toISOString(), lastRunAt: row.last_run_at?.toISOString() ?? null, strategyId: row.strategy_id,
      owner: { id: row.user_id, email: row.email, username: row.username }, trades: row.trades,
    })),
    total: Number(result.rows[0]?.total ?? 0),
    page,
    pageSize: PAGE_SIZE,
  };
}

/** The rest of the Trading tab: orders, slippage, connections, kill switches, skip reasons, global pause. */
export async function getTradingHealth(db: Db = getPool()) {
  const [orders, states, connections, halted, skips, pause] = await Promise.all([
    db.query<{ id: string; symbol: string; direction: string; state: string; planned: string; fill: string | null; pnl: string | null; risk: string; currency: string; error: string | null; created_at: Date; email: string; username: string | null; environment: string | null }>(
      `SELECT i.id, i.symbol, i.direction, i.state, i.planned_entry::text AS planned, i.fill_price::text AS fill, i.realized_pnl::text AS pnl,
              i.risk_amount::text AS risk, i.account_currency AS currency, i.error, i.created_at, u.email, u.username, bc.environment
         FROM order_intents AS i JOIN auth_users AS u ON u.id = i.user_id LEFT JOIN broker_connections AS bc ON bc.id = i.connection_id
        ORDER BY i.created_at DESC LIMIT 100`,
    ),
    db.query<{ state: string; count: number }>(
      "SELECT state, COUNT(*)::int AS count FROM order_intents WHERE created_at > now() - interval '30 days' GROUP BY state ORDER BY count DESC",
    ),
    db.query<{ id: string; broker: string; environment: string; label: string; status: string; last_error: string | null; consecutive_failures: number; email: string; username: string | null }>(
      `SELECT bc.id, bc.broker, bc.environment, bc.label, bc.status, bc.last_error, bc.consecutive_failures, u.email, u.username
         FROM broker_connections AS bc JOIN auth_users AS u ON u.id = bc.user_id
        WHERE bc.status <> 'disconnected' AND (bc.status = 'error' OR bc.consecutive_failures > 0)
        ORDER BY bc.consecutive_failures DESC, bc.updated_at DESC LIMIT 50`,
    ),
    db.query<{ id: string; email: string; username: string | null; trading_halted_at: Date }>(
      "SELECT id, email, username, trading_halted_at FROM auth_users WHERE trading_halted_at IS NOT NULL ORDER BY trading_halted_at DESC LIMIT 50",
    ),
    db.query<{ reason: string; count: number }>(
      `SELECT COALESCE(status_reason, '(no reason given)') AS reason, COUNT(*)::int AS count FROM strategy_signals
        WHERE status = 'SKIPPED' AND generated_at > now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    ),
    brokerTradingPause(db),
  ]);
  return {
    pause,
    states: states.rows,
    orders: orders.rows.map((row) => {
      const instrument = getInstrument(row.symbol);
      const planned = Number(row.planned);
      const fill = row.fill === null ? null : Number(row.fill);
      // Slippage in points against the trade: positive means a worse fill than planned.
      const slippage = fill === null || !instrument ? null : ((row.direction === "BUY" ? fill - planned : planned - fill) / instrument.pipSize);
      return {
        id: row.id, symbol: row.symbol, direction: row.direction, state: row.state, planned, fill, slippagePoints: slippage,
        pnl: row.pnl === null ? null : Number(row.pnl), risk: Number(row.risk), currency: row.currency, error: row.error,
        createdAt: row.created_at.toISOString(), owner: row.username ? `@${row.username}` : row.email, environment: row.environment,
      };
    }),
    connections: connections.rows,
    killSwitches: halted.rows.map((row) => ({ id: row.id, who: row.username ? `@${row.username}` : row.email, since: row.trading_halted_at.toISOString() })),
    skipReasons: skips.rows,
  };
}

/** Pauses a user's running strategy on behalf of staff, and tells the owner why. */
export async function pauseDeploymentAsStaff(id: string, reason: unknown, db: Db = getPool()) {
  const text = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
  if (!text) throw new AdminError("Say why it is being paused; the owner is told.");
  const found = await db.query<{ user_id: string; name: string; status: string; plan: string; role: string }>(
    `SELECT d.user_id, d.name, d.status, u.plan, u.role FROM strategy_deployments AS d JOIN auth_users AS u ON u.id = d.user_id WHERE d.id = $1`,
    [id],
  );
  const row = found.rows[0];
  if (!row) throw new AdminError("That running strategy was not found.", 404);
  if (row.status !== "active") throw new AdminError("It is not running.", 409);
  const { limits } = getEntitlements({ plan: row.plan === "pro" ? "pro" : "free", role: row.role as "user" });
  await changeDeployment(row.user_id, id, { action: "pause", reason: `Paused by CorraTrade staff: ${text}` }, { maxActive: limits.activeDeployments });
  await notify(row.user_id, {
    category: "account",
    title: `CorraTrade paused "${row.name}"`,
    body: `${text} You can resume it from Strategies when it is safe to.`,
    link: "/strategies",
    dedupeKey: `staff-pause:${id}:${Date.now()}`,
  });
  return { owner: row.user_id, name: row.name, reason: text };
}
