// Admin console: every saved strategy in the app, with its latest test and how
// it has done live, sortable in the database.
//
// "Latest test" is the newest completed test of the strategy's CURRENT rules
// (the saved rules equal the tested version's rules; jsonb equality ignores
// key order). If the rules were edited after the last test, the newest test of
// any earlier version is shown and flagged "edited since test".

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { PAGE_SIZE } from "./users";

type Db = Pick<PoolClient, "query">;

/** Fewer test trades than this and a strategy's numbers are greyed out and ranked last. */
export const MIN_TRUSTED_TRADES = 30;

const BASE_SQL = `
  SELECT s.id, s.name, s.user_id, s.created_at, s.updated_at,
         s.definition->>'entryTimeframe' AS timeframe,
         u.email AS owner_email, u.username AS owner_username,
         t.completed_at AS tested_at, COALESCE(t.current, false) AS tested_current, t.run_id,
         -- Only numbers the server produced by running the test itself (report.serverCheck,
         -- see apps/web/src/lib/server/verified-test.ts); a browser's report is never shown here.
         COALESCE(t.report->'serverCheck'->>'verified', '') = 'true' AS verified,
         COALESCE(t.report->'serverCheck'->>'trades', t.report->'serverCheck'->>'tradeCount')::int AS trades,
         (t.report->'serverCheck'->>'winRatePct')::float AS win_rate,
         (t.report->'serverCheck'->>'avgR')::float AS avg_r,
         (t.report->'serverCheck'->>'ciLowR')::float AS ci_low,
         (t.report->'serverCheck'->>'ciHighR')::float AS ci_high,
         (t.report->'serverCheck'->>'profitFactor')::float AS profit_factor,
         (t.report->'serverCheck'->>'gatePassed')::boolean AS gate_passed,
         (t.report->'serverCheck'->>'testedAt')::timestamptz AS verified_at,
         live.running, live.live_trades, live.live_wins, live.live_avg_r
    FROM tester_strategies AS s
    JOIN auth_users AS u ON u.id = s.user_id
    LEFT JOIN LATERAL (
      SELECT r.id AS run_id, r.report, r.completed_at, (v.definition = s.definition) AS current
        FROM tester_runs AS r JOIN tester_strategy_versions AS v ON v.id = r.version_id
       WHERE r.status = 'completed' AND r.user_id = s.user_id AND COALESCE(r.settings->>'check', '') = ''
         AND (v.strategy_id = s.id OR v.definition = s.definition)
       ORDER BY (v.definition = s.definition) DESC, r.completed_at DESC
       LIMIT 1
    ) AS t ON true
    LEFT JOIN LATERAL (
      SELECT (SELECT COUNT(*) FROM strategy_deployments AS d WHERE d.strategy_id = s.id AND d.status = 'active')::int AS running,
             COUNT(*)::int AS live_trades,
             COUNT(*) FILTER (WHERE x.pnl > 0)::int AS live_wins,
             AVG(x.pnl / NULLIF(x.risk, 0))::float AS live_avg_r
        FROM (
          SELECT p.pnl_usd AS pnl, p.risk_usd AS risk
            FROM paper_trades AS p JOIN strategy_deployments AS d ON d.id = p.deployment_id
           WHERE d.strategy_id = s.id AND p.status = 'CLOSED'
          UNION ALL
          SELECT i.realized_pnl, i.risk_amount
            FROM order_intents AS i JOIN strategy_deployments AS d ON d.id = i.deployment_id
           WHERE d.strategy_id = s.id AND i.state = 'closed' AND i.realized_pnl IS NOT NULL
        ) AS x
    ) AS live ON true`;

type Row = {
  id: string; name: string; user_id: string; created_at: Date; updated_at: Date; timeframe: string | null;
  owner_email: string; owner_username: string | null; tested_at: Date | null; tested_current: boolean; run_id: string | null;
  verified: boolean; verified_at: Date | null;
  trades: number | null; win_rate: number | null; avg_r: number | null; ci_low: number | null; ci_high: number | null;
  profit_factor: number | null; gate_passed: boolean | null;
  running: number; live_trades: number; live_wins: number; live_avg_r: number | null;
};

function toStrategy(row: Row) {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.user_id,
    ownerEmail: row.owner_email,
    ownerUsername: row.owner_username,
    timeframe: row.timeframe,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    test: row.tested_at
      ? {
          runId: row.run_id,
          testedAt: row.tested_at.toISOString(),
          current: row.tested_current,
          /** The numbers below come from the server's own re-run; false means not checked yet (all null). */
          verified: row.verified,
          verifiedAt: row.verified_at?.toISOString() ?? null,
          trades: row.trades ?? 0,
          winRatePct: row.win_rate,
          avgR: row.avg_r,
          ciLowR: row.ci_low,
          ciHighR: row.ci_high,
          profitFactor: row.profit_factor,
          gatePassed: row.gate_passed,
          trusted: row.verified && (row.trades ?? 0) >= MIN_TRUSTED_TRADES,
        }
      : null,
    live: {
      running: row.running ?? 0,
      trades: row.live_trades ?? 0,
      winRatePct: row.live_trades ? (row.live_wins / row.live_trades) * 100 : null,
      avgR: row.live_avg_r,
    },
  };
}
export type AdminStrategyRow = ReturnType<typeof toStrategy>;

/**
 * Sortable columns. "rank" (the default) puts strategies with enough test
 * trades first, best average R first, so a lucky 5-for-5 never tops the list.
 */
const STRATEGY_SORTS: Record<string, string> = {
  rank: "(COALESCE(trades, 0) >= ${MIN}) DESC, avg_r",
  owner: "COALESCE(owner_username, owner_email)",
  name: "lower(name)",
  win_rate: "win_rate",
  avg_r: "avg_r",
  profit_factor: "profit_factor",
  trades: "trades",
  gate: "gate_passed",
  live_trades: "live_trades",
  live_avg_r: "live_avg_r",
  updated: "updated_at",
  created: "created_at",
};

export type StrategyListQuery = {
  q?: string | null;
  owner?: string | null;
  timeframe?: string | null;
  gate?: string | null;
  minTrades?: number | null;
  running?: string | null;
  sort?: string | null;
  dir?: string | null;
  page?: number;
};

export async function listAllStrategies(query: StrategyListQuery, db: Db = getPool()) {
  const sort = (STRATEGY_SORTS[query.sort ?? ""] ?? STRATEGY_SORTS.rank).replace("${MIN}", String(MIN_TRUSTED_TRADES));
  // "rank" leads with the trusted flag (always best first); the direction applies to the measure.
  const direction = query.dir === "asc" ? "ASC" : "DESC";
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const like = (value: string | null | undefined) => (value?.trim() ? `%${value.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null);
  const timeframe = ["M15", "H1", "H4", "D1"].includes(query.timeframe ?? "") ? query.timeframe : null;
  const gate = query.gate === "passed" ? true : query.gate === "failed" ? false : null;
  const minTrades = Number.isFinite(query.minTrades) && (query.minTrades ?? 0) > 0 ? Math.floor(query.minTrades!) : null;
  const running = query.running === "yes" ? true : null;
  const result = await db.query<Row & { total: string }>(
    `SELECT *, COUNT(*) OVER () AS total FROM (${BASE_SQL}) AS x
      WHERE ($1::text IS NULL OR name ILIKE $1 OR owner_email ILIKE $1 OR owner_username ILIKE $1)
        AND ($2::text IS NULL OR owner_email ILIKE $2 OR owner_username ILIKE $2)
        AND ($3::text IS NULL OR timeframe = $3)
        AND ($4::boolean IS NULL OR gate_passed = $4)
        AND ($5::int IS NULL OR COALESCE(trades, 0) >= $5)
        AND ($6::boolean IS NULL OR running > 0)
      ORDER BY ${sort} ${direction} NULLS LAST, updated_at DESC, id
      LIMIT ${PAGE_SIZE} OFFSET $7`,
    [like(query.q), like(query.owner), timeframe, gate, minTrades, running, (page - 1) * PAGE_SIZE],
  );
  return { strategies: result.rows.map(toStrategy), total: Number(result.rows[0]?.total ?? 0), page, pageSize: PAGE_SIZE };
}

/** Latest tests not yet run again on the server, newest first, for the "verify" batch; and how many there are. */
export async function unverifiedLatestRuns(limit: number, db: Db = getPool()) {
  const result = await db.query<{ id: string; run_id: string }>(
    `SELECT x.id, x.run_id FROM (${BASE_SQL}) AS x WHERE x.run_id IS NOT NULL AND NOT x.verified ORDER BY x.tested_at DESC LIMIT $1`,
    [limit],
  );
  const remaining = await db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM (${BASE_SQL}) AS x WHERE x.run_id IS NOT NULL AND NOT x.verified`);
  return { runs: result.rows, remaining: remaining.rows[0]?.n ?? 0 };
}

/** One strategy in full: rules, versions, test runs, deployments and live trades. */
export async function getStrategyDetail(id: string, db: Db = getPool()) {
  const found = await db.query<Row & { definition: unknown }>(
    `SELECT x.*, s.definition FROM (${BASE_SQL}) AS x JOIN tester_strategies AS s ON s.id = x.id WHERE x.id = $1`,
    [id],
  );
  const row = found.rows[0];
  if (!row) return null;
  const [versions, runs, deployments, trades] = await Promise.all([
    db.query(
      `SELECT v.id, v.created_at, v.definition, (v.definition = s.definition) AS current
         FROM tester_strategy_versions AS v JOIN tester_strategies AS s ON s.id = $1
        WHERE v.user_id = s.user_id AND (v.strategy_id = s.id OR v.definition = s.definition)
        ORDER BY v.created_at DESC LIMIT 50`,
      [id],
    ),
    db.query(
      `SELECT r.id, r.version_id, r.pairs, r.status, r.created_at, r.completed_at, r.report
         FROM tester_runs AS r JOIN tester_strategy_versions AS v ON v.id = r.version_id JOIN tester_strategies AS s ON s.id = $1
        WHERE r.user_id = s.user_id AND (v.strategy_id = s.id OR v.definition = s.definition)
        ORDER BY r.created_at DESC LIMIT 30`,
      [id],
    ),
    db.query(
      `SELECT id, name, mode, status, instruments, paused_reason, created_at, last_run_at FROM strategy_deployments WHERE strategy_id = $1 ORDER BY created_at DESC`,
      [id],
    ),
    db.query(
      `SELECT * FROM (
         SELECT 'paper' AS source, p.symbol, p.side AS direction, p.status, p.pnl_usd::float AS pnl, p.risk_usd::float AS risk, p.exit_reason, p.opened_at AS opened, p.closed_at AS closed
           FROM paper_trades AS p JOIN strategy_deployments AS d ON d.id = p.deployment_id WHERE d.strategy_id = $1
         UNION ALL
         SELECT 'broker', i.symbol, i.direction, i.state, i.realized_pnl::float, i.risk_amount::float, i.exit_reason, i.created_at, i.closed_at
           FROM order_intents AS i JOIN strategy_deployments AS d ON d.id = i.deployment_id WHERE d.strategy_id = $1
       ) AS t ORDER BY opened DESC LIMIT 100`,
      [id],
    ),
  ]);
  return {
    strategy: toStrategy(row),
    definition: row.definition,
    versions: versions.rows,
    runs: runs.rows,
    deployments: deployments.rows,
    trades: trades.rows,
  };
}
