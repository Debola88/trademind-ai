// Pauses running strategies whose live trades have drifted far below what
// their test predicted (see packages/shared/src/strategy-runner/drift.mjs).
// Only trades of the version that is running count, and only against the
// test of that same version: an edited strategy starts with a clean slate.

import type { PoolClient } from "pg";
import { driftReason, liveDrift } from "@trademind/shared/strategy-runner/drift";
import { HEALTH_WATCH_Z } from "@trademind/shared/strategy-runner/health";
import { getPool } from "../market-data-store";
import { notify } from "../mail/notifications";
import { cancelWaitingOrders } from "./deployments-store";

type Db = Pick<PoolClient, "query">;

type Candidate = {
  id: string;
  user_id: string;
  name: string;
  run_id: string | null;
  /** The server's own re-run of the test (report.serverCheck), when it has one with a spread. */
  verified_avg_r: string | null;
  verified_std_r: string | null;
  /** The test as the author's browser reported it: used only until the server has verified it. */
  reported_avg_r: string | null;
  reported_std_r: string | null;
  live_r: string[] | null;
};

/** Runs a stored test again on the server; the job route supplies it (the test runner lives in the web app). */
/** `db` is the job's own connection: verification must use it, not ask the pool for another. */
export type TestVerifier = (runId: string, options: { timeLimitMs: number; db: Db }) => Promise<{ test: { avgR: number | null; stdR?: number | null } | null }>;

let registeredVerifier: TestVerifier | null = null;

/** Called by the web app before running jobs, so this check can verify tests it finds unverified. */
export function setTestVerifier(verifier: TestVerifier | null) {
  registeredVerifier = verifier;
}

/** Time the check may spend verifying tests in one run (each takes a few seconds). */
export const VERIFY_BUDGET_MS = 15_000;

/**
 * The test numbers to compare live trades with. Verified numbers (CorraTrade
 * ran the test itself) are used whenever they exist; an unverified test is
 * verified now when time allows. Until then the author's own report is used,
 * so no running strategy loses its protection. That report can only affect
 * the author's own strategy.
 */
async function baseline(row: Candidate, verify: TestVerifier | null, timeLeft: () => number, db: Db) {
  const number = (value: string | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
  if (row.verified_avg_r !== null && row.verified_std_r !== null) {
    return { avgR: number(row.verified_avg_r), stdR: number(row.verified_std_r), verified: true };
  }
  // At least 3 seconds left, or the test is not started: a test cannot be stopped part-way through one market.
  if (row.run_id && verify && timeLeft() >= 3_000) {
    try {
      const result = await verify(row.run_id, { timeLimitMs: timeLeft(), db });
      if (result.test && result.test.stdR != null) return { avgR: result.test.avgR, stdR: result.test.stdR, verified: true };
    } catch (error) {
      console.warn("A strategy's test could not be verified for the drift check.", error);
    }
  }
  return { avgR: number(row.reported_avg_r), stdR: number(row.reported_std_r), verified: false };
}

export async function pauseDriftedStrategies(
  db: Db = getPool(),
  deps: { notify: typeof notify; verify?: TestVerifier | null; now?: () => number; budgetMs?: number } = { notify },
) {
  const verify = deps.verify === undefined ? registeredVerifier : deps.verify;
  const now = deps.now ?? Date.now;
  const started = now();
  // The caller passes what is left of its own time limit; verifying is skipped when there is none.
  const budget = Math.min(deps.budgetMs ?? VERIFY_BUDGET_MS, VERIFY_BUDGET_MS);
  const timeLeft = () => budget - (now() - started);
  const candidates = await db.query<Candidate>(
    `SELECT d.id, d.user_id, d.name, test.id AS run_id,
            test.report->'serverCheck'->>'avgR' AS verified_avg_r,
            test.report->'serverCheck'->>'stdR' AS verified_std_r,
            test.report->'pooled'->>'avgR' AS reported_avg_r,
            test.report->'pooled'->>'stdR' AS reported_std_r,
            ARRAY(
              SELECT r::text FROM (
                SELECT t.pnl_usd / NULLIF(t.risk_usd, 0) AS r, t.closed_at
                  FROM paper_trades AS t
                 WHERE t.deployment_id = d.id AND t.version_id = d.version_id AND t.status = 'CLOSED'
                UNION ALL
                SELECT o.realized_pnl / NULLIF(o.risk_amount, 0), o.closed_at
                  FROM order_intents AS o
                 WHERE o.deployment_id = d.id AND o.version_id = d.version_id AND o.state = 'closed' AND o.realized_pnl IS NOT NULL
              ) AS trades WHERE r IS NOT NULL ORDER BY closed_at
            ) AS live_r
       FROM strategy_deployments AS d
       LEFT JOIN LATERAL (
         SELECT id, report FROM tester_runs
          WHERE version_id = d.version_id AND status = 'completed' AND COALESCE(settings->>'check', '') = ''
          ORDER BY created_at DESC LIMIT 1
       ) AS test ON true
      WHERE d.status = 'active' AND d.mode IN ('paper', 'broker')`,
  );

  const paused: string[] = [];
  let warned = 0;
  let verifiedNow = 0;
  let unverified = 0;
  for (const row of candidates.rows) {
    const live = (row.live_r ?? []).map(Number);
    // Nothing to compare yet: no need to spend time verifying.
    if (live.length === 0) continue;
    const hadCheck = row.verified_avg_r !== null && row.verified_std_r !== null;
    const test = await baseline(row, verify, timeLeft, db);
    if (test.verified && !hadCheck) verifiedNow += 1;
    if (!test.verified && row.run_id) unverified += 1;
    const drift = liveDrift({ avgR: test.avgR, stdR: test.stdR }, live);
    // Strategy Health "Watch": below the test, but not far enough to pause. A
    // heads-up at most once every 10 trades, so a long rough patch is not a stream of messages.
    if (drift.status === "ok" && drift.z !== null && drift.z < -HEALTH_WATCH_Z) {
      try {
        await deps.notify(
          row.user_id,
          {
            category: "trade_alerts",
            title: `${row.name} needs a look`,
            body: `Its ${drift.trades} live trades are running below what its test suggested. It may be a rough patch; check it before risking more.`,
            link: "/overview",
            dedupeKey: `health-watch:${row.id}:${Math.floor(drift.trades / 10)}`,
          },
          db,
        );
        warned += 1;
      } catch (error) {
        console.warn("A Strategy Health notice could not be sent.", error);
      }
      continue;
    }
    if (drift.status !== "drifted") continue;

    const reason = driftReason(drift);
    const updated = await db.query(
      "UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now() WHERE id = $1 AND status = 'active'",
      [row.id, reason.slice(0, 300)],
    );
    if (!updated.rowCount) continue;
    // As a manual pause does: an order waiting for approval must not go out after this.
    await cancelWaitingOrders(db, row.id, "The strategy was paused automatically.");
    await db.query("INSERT INTO deployment_events (deployment_id, user_id, kind, detail) VALUES ($1, $2, 'auto_paused', $3::jsonb)", [
      row.id,
      row.user_id,
      JSON.stringify({ reason, drift }),
    ]);
    await deps.notify(
      row.user_id,
      {
        category: "account",
        title: `${row.name} was paused`,
        body: reason,
        link: "/strategies",
        dedupeKey: `drift-paused:${row.id}:${drift.trades}`,
        email: { template: "strategy-paused", variables: { strategyName: row.name, reason, manageUrl: "/strategies" } },
      },
      db,
    );
    paused.push(row.id);
  }
  return { checked: candidates.rows.length, paused: paused.length, warned, verifiedNow, unverified };
}
