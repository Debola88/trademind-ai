// Challenge Guard on the server: reads a challenge's trades and acts on the
// decision from packages/shared/src/prop/guard.mjs before a new trade opens.

import type { PoolClient } from "pg";
import { challengeState, guardDecision, normalizeChallengeSetup, type ChallengeSetup, type ChallengeState } from "@trademind/shared/prop/guard";
import { tradingDayIndex } from "@trademind/shared/prop/simulate";
import type { NotifyInput } from "../mail/notifications";

type Db = Pick<PoolClient, "query">;

/**
 * The challenge's closed trades (in R) since it started, from paper trades and
 * broker orders of this deployment, and how many trades are still open.
 */
export async function challengeTrades(db: Db, deploymentId: string, since: string) {
  const [closed, open] = await Promise.all([
    db.query<{ r: string; closed_at: Date }>(
      `SELECT r::text, closed_at FROM (
         SELECT t.pnl_usd / NULLIF(t.risk_usd, 0) AS r, t.closed_at
           FROM paper_trades AS t
          WHERE t.deployment_id = $1 AND t.status = 'CLOSED' AND t.closed_at >= $2
         UNION ALL
         SELECT o.realized_pnl / NULLIF(o.risk_amount, 0), o.closed_at
           FROM order_intents AS o
          WHERE o.deployment_id = $1 AND o.state = 'closed' AND o.realized_pnl IS NOT NULL AND o.closed_at >= $2
       ) AS trades
       WHERE r IS NOT NULL AND closed_at IS NOT NULL
       ORDER BY closed_at`,
      [deploymentId, since],
    ),
    db.query<{ count: string }>(
      `SELECT ((SELECT COUNT(*) FROM paper_trades WHERE deployment_id = $1 AND status = 'OPEN')
             -- An order waiting for approval can still become a trade (until its entry window passes).
             + (SELECT COUNT(*) FROM order_intents WHERE deployment_id = $1
                  AND (state IN ('approved', 'submitted', 'open')
                       OR (state = 'pending_approval' AND (expires_at IS NULL OR expires_at >= now())))))::text AS count`,
      [deploymentId],
    ),
  ]);
  return {
    trades: closed.rows.map((row) => ({ closedMs: row.closed_at.getTime(), r: Number(row.r) })),
    openTrades: Number(open.rows[0]?.count ?? 0),
  };
}

export async function loadChallengeState(db: Db, deploymentId: string, rawSetup: unknown, now: Date): Promise<{ setup: ChallengeSetup; state: ChallengeState } | null> {
  const setup = normalizeChallengeSetup(rawSetup);
  if (!setup) return null;
  const { trades, openTrades } = await challengeTrades(db, deploymentId, setup.startedAt);
  return { setup, state: challengeState({ setup, trades, openTrades, nowMs: now.getTime() }) };
}

/**
 * Checks a new trade against the challenge. Returns null to go ahead, or the
 * reason it was skipped (and, when needed, pauses the strategy and tells the user).
 */
export async function applyChallengeGuard(
  db: Db,
  deployment: { id: string; user_id: string; name: string; prop_challenge: unknown },
  now: Date,
  notify: (userId: string, input: NotifyInput) => Promise<void>,
): Promise<string | null> {
  if (!deployment.prop_challenge) return null;
  const loaded = await loadChallengeState(db, deployment.id, deployment.prop_challenge, now);
  if (!loaded) return null;
  const decision = guardDecision(loaded.state, { newRiskPct: loaded.setup.riskPct });
  if (decision.action === "allow") return null;

  const safely = async (input: NotifyInput) => {
    try {
      await notify(deployment.user_id, input);
    } catch (error) {
      console.warn("A Challenge Guard notification could not be delivered.", error);
    }
  };

  if (decision.action === "skip") {
    // One notice per trading day, however many signals are skipped.
    const day = tradingDayIndex(now.getTime(), loaded.setup.ruleset.dayResetUtcHour);
    await safely({
      category: "trade_alerts",
      title: `${deployment.name}: Challenge Guard stopped trading for today`,
      body: decision.reason,
      link: "/strategies",
      dedupeKey: `prop-guard-daily:${deployment.id}:${day}`,
    });
    return decision.reason;
  }

  const updated = await db.query(
    "UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now() WHERE id = $1 AND status = 'active'",
    [deployment.id, decision.reason.slice(0, 300)],
  );
  if (updated.rowCount) {
    // An order still waiting for approval could break the very limit this pause protects.
    await db.query(
      "UPDATE order_intents SET state = 'cancelled', error = $2, updated_at = now() WHERE deployment_id = $1 AND state IN ('pending_approval', 'approved')",
      [deployment.id, "Challenge Guard paused the strategy."],
    );
    await db.query("INSERT INTO deployment_events (deployment_id, user_id, kind, detail) VALUES ($1, $2, 'auto_paused', $3::jsonb)", [
      deployment.id,
      deployment.user_id,
      JSON.stringify({ reason: decision.reason, guard: decision.kind, state: loaded.state }),
    ]);
    await safely({
      category: "account",
      title: decision.kind === "target" ? `${deployment.name}: challenge target reached` : `${deployment.name} was paused by Challenge Guard`,
      body: decision.reason,
      link: "/strategies",
      dedupeKey: `prop-guard:${deployment.id}:${decision.kind}:${loaded.state.trades}`,
      email: { template: "strategy-paused", variables: { strategyName: deployment.name, reason: decision.reason, manageUrl: "/strategies" } },
    });
  }
  return decision.reason;
}
