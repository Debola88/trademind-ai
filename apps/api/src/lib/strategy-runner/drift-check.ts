// Pauses running strategies whose live trades have drifted far below what
// their test predicted (see packages/shared/src/strategy-runner/drift.mjs).
// Only trades of the version that is running count, and only against the
// test of that same version: an edited strategy starts with a clean slate.

import type { PoolClient } from "pg";
import { driftReason, liveDrift } from "@trademind/shared/strategy-runner/drift";
import { HEALTH_WATCH_Z } from "@trademind/shared/strategy-runner/health";
import { getPool } from "../market-data-store";
import { notify } from "../mail/notifications";

type Db = Pick<PoolClient, "query">;

type Candidate = {
  id: string;
  user_id: string;
  name: string;
  avg_r: string | null;
  std_r: string | null;
  live_r: string[] | null;
};

export async function pauseDriftedStrategies(db: Db = getPool(), deps: { notify: typeof notify } = { notify }) {
  const candidates = await db.query<Candidate>(
    `SELECT d.id, d.user_id, d.name,
            test.report->'pooled'->>'avgR' AS avg_r,
            test.report->'pooled'->>'stdR' AS std_r,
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
         SELECT report FROM tester_runs
          WHERE version_id = d.version_id AND status = 'completed'
          ORDER BY created_at DESC LIMIT 1
       ) AS test ON true
      WHERE d.status = 'active' AND d.mode IN ('paper', 'broker')`,
  );

  const paused: string[] = [];
  let warned = 0;
  for (const row of candidates.rows) {
    const number = (value: string | null) => (value === null || value === "" ? null : Number(value));
    const drift = liveDrift({ avgR: number(row.avg_r), stdR: number(row.std_r) }, (row.live_r ?? []).map(Number));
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
  return { checked: candidates.rows.length, paused: paused.length, warned };
}
