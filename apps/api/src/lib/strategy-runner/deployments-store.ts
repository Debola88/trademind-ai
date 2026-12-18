// Deployments: a user's strategy running live on chosen markets.
//
// Rules enforced here:
//   - A deployment always runs one fixed version of the rules. Editing the
//     saved strategy never changes what is running until the user publishes.
//   - A market can be in only one of a user's running deployments on the same
//     account at a time (the same broker account, or paper, or signals), so two
//     strategies never trade the same market against each other. Different
//     broker accounts are separate: the same pair may run on each.
//   - Every change is written to deployment_events.

import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import type { PoolClient } from "pg";
import { assertValidStrategy } from "@trademind/shared/strategy-dsl/schema";
import { isInstrumentSymbol } from "@trademind/shared/instruments/registry";
import { DEFAULT_BUFFER_PCT, normalizeChallengeSetup, type ChallengeSetup } from "@trademind/shared/prop/guard";
import type { PropRuleset } from "@trademind/shared/prop/rulesets";
import { graduationStatus, probationRefusal } from "@trademind/shared/strategy-runner/graduation";
import { getPool } from "../market-data-store";
import { assertStrategyOpen, hashDefinition, TesterError, upsertVersion } from "../tester-store";

type Db = Pick<PoolClient, "query">;

export type DeploymentMode = "signals" | "paper" | "broker";

export type ExecutionLimits = {
  approval: "approve_each" | "auto";
  maxRiskPercent: number;
  maxDailyLossPercent: number;
  maxOpenPositions: number;
  /** Trades allowed on one market at once. 1 is how the strategy was backtested. */
  maxPerMarket: number;
  maxLeverage: number;
};

export const DEFAULT_EXECUTION_LIMITS: ExecutionLimits = { approval: "approve_each", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxPerMarket: 1, maxLeverage: 10 };

function checkLimits(limits: ExecutionLimits) {
  const ok =
    (limits.approval === "approve_each" || limits.approval === "auto") &&
    limits.maxRiskPercent > 0 && limits.maxRiskPercent <= 5 &&
    limits.maxDailyLossPercent > 0 && limits.maxDailyLossPercent <= 20 &&
    Number.isInteger(limits.maxOpenPositions) && limits.maxOpenPositions >= 1 && limits.maxOpenPositions <= 20 &&
    Number.isInteger(limits.maxPerMarket) && limits.maxPerMarket >= 1 && limits.maxPerMarket <= limits.maxOpenPositions &&
    limits.maxLeverage >= 1 && limits.maxLeverage <= 100;
  if (!ok) {
    throw new TesterError(
      "Check the limits: risk 0-5%, daily loss 0-20%, 1-20 open positions, trades per market from 1 up to the open positions, leverage 1-100.",
      400,
    );
  }
}

/**
 * Live (real-money) trading only follows rules that have a completed test.
 * Practice accounts and the owner are exempt: nothing is at risk on a practice account.
 */
async function requireCompletedTest(db: Db, versionId: string, environment: "practice" | "live", skipTest?: boolean) {
  if (skipTest || environment === "practice") return;
  const tested = await db.query("SELECT 1 FROM tester_runs WHERE version_id = $1 AND status = 'completed' LIMIT 1", [versionId]);
  if ((tested.rowCount ?? 0) === 0) {
    throw new TesterError("Test these exact rules in the Strategy Tester before trading them through a broker.", 409);
  }
}

/**
 * What a version of rules has shown so far: its latest completed test, and the
 * R of every closed paper trade and practice-account trade of it (live trades
 * do not count towards graduating to live).
 */
export async function forwardEvidence(db: Db, userId: string, versionId: string) {
  const result = await db.query<{ pooled: Record<string, number | null> | null; forward_r: string[] | null }>(
    `SELECT (SELECT report->'pooled' FROM tester_runs WHERE version_id = $2 AND status = 'completed' ORDER BY created_at DESC LIMIT 1) AS pooled,
            ARRAY(
              SELECT r::text FROM (
                SELECT t.pnl_usd / NULLIF(t.risk_usd, 0) AS r, t.closed_at
                  FROM paper_trades AS t
                  JOIN strategy_deployments AS d ON d.id = t.deployment_id AND d.user_id = $1
                 WHERE t.version_id = $2 AND t.status = 'CLOSED'
                UNION ALL
                SELECT o.realized_pnl / NULLIF(o.risk_amount, 0), o.closed_at
                  FROM order_intents AS o
                  JOIN broker_connections AS c ON c.id = o.connection_id AND c.environment = 'practice'
                 WHERE o.user_id = $1 AND o.version_id = $2 AND o.state = 'closed' AND o.realized_pnl IS NOT NULL
              ) AS trades WHERE r IS NOT NULL ORDER BY closed_at
            ) AS forward_r`,
    [userId, versionId],
  );
  const row = result.rows[0];
  const pooled = row?.pooled ?? null;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    backtest: pooled ? { avgR: number(pooled.avgR), stdR: number(pooled.stdR), ciLowR: number(pooled.ciLowR) } : null,
    forwardR: (row?.forward_r ?? []).map(Number).filter(Number.isFinite),
  };
}

/** Where rules stand on the way to live trading (see shared/strategy-runner/graduation). */
export async function graduationOf(db: Db, userId: string, versionId: string) {
  return graduationStatus(await forwardEvidence(db, userId, versionId));
}

/** A live account only takes rules that have not graduated at a small size. The owner and practice accounts are exempt. */
async function requireGraduatedSize(db: Db, userId: string, versionId: string, environment: "practice" | "live", maxRiskPercent: number, skip?: boolean) {
  if (skip || environment !== "live") return;
  const refusal = probationRefusal(maxRiskPercent, await graduationOf(db, userId, versionId));
  if (refusal) throw new TesterError(refusal, 409);
}

async function requireConnection(db: Db, userId: string, connectionId: string | undefined) {
  if (!connectionId) throw new TesterError("Choose the broker account to trade.", 400);
  const connection = await db.query<{ status: string; environment: string }>(
    "SELECT status, environment FROM broker_connections WHERE id = $1 AND user_id = $2",
    [connectionId, userId],
  );
  const row = connection.rows[0];
  if (!row || row.status !== "active") throw new TesterError("That broker connection is not working. Reconnect it in Settings.", 409);
  return row.environment as "practice" | "live";
}

async function savePermissions(db: Db, userId: string, deploymentId: string, limits: ExecutionLimits) {
  await db.query(
    `INSERT INTO execution_permissions (deployment_id, user_id, approval, max_risk_percent, max_daily_loss_percent, max_open_positions, max_leverage, max_per_market)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (deployment_id) DO UPDATE SET approval = EXCLUDED.approval, max_risk_percent = EXCLUDED.max_risk_percent,
       max_daily_loss_percent = EXCLUDED.max_daily_loss_percent, max_open_positions = EXCLUDED.max_open_positions,
       max_leverage = EXCLUDED.max_leverage, max_per_market = EXCLUDED.max_per_market, updated_at = now()`,
    [deploymentId, userId, limits.approval, limits.maxRiskPercent, limits.maxDailyLossPercent, limits.maxOpenPositions, limits.maxLeverage, limits.maxPerMarket],
  );
}
export type DeploymentStatus = "active" | "paused" | "stopped";

export type Deployment = {
  id: string;
  strategyId: string | null;
  versionId: string;
  name: string;
  instruments: string[];
  mode: DeploymentMode;
  status: DeploymentStatus;
  pausedReason: string | null;
  paperStartingBalance: number;
  activatedAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  brokerConnectionId: string | null;
  limits: ExecutionLimits | null;
  /** True when the saved strategy's rules differ from the running version. */
  hasUnpublishedChanges: boolean;
  entryTimeframe: string;
  /** The prop-firm challenge this strategy runs under Challenge Guard, if any. */
  propChallenge: ChallengeSetup | null;
};

type DeploymentRow = {
  id: string;
  strategy_id: string | null;
  version_id: string;
  name: string;
  instruments: string[];
  mode: DeploymentMode;
  status: DeploymentStatus;
  paused_reason: string | null;
  paper_starting_balance: string;
  activated_at: Date;
  updated_at: Date;
  last_run_at: Date | null;
  broker_connection_id: string | null;
  approval: ExecutionLimits["approval"] | null;
  max_risk_percent: string | null;
  max_daily_loss_percent: string | null;
  max_open_positions: number | null;
  max_per_market: number | null;
  max_leverage: string | null;
  version_hash: string;
  entry_timeframe: string;
  strategy_definition: unknown | null;
  prop_challenge: unknown | null;
  version_risk_percent: string | null;
};

const SELECT_DEPLOYMENT = `
  SELECT d.id, d.strategy_id, d.version_id, d.name, d.instruments, d.mode, d.status,
         d.paused_reason, d.paper_starting_balance::text, d.activated_at, d.updated_at,
         d.last_run_at, d.broker_connection_id, p.approval, p.max_risk_percent::text, p.max_daily_loss_percent::text,
         p.max_open_positions, p.max_per_market, p.max_leverage::text, v.definition_hash AS version_hash,
         v.definition->>'entryTimeframe' AS entry_timeframe,
         s.definition AS strategy_definition, d.prop_challenge,
         v.definition->'risk'->>'riskPercent' AS version_risk_percent
    FROM strategy_deployments AS d
    JOIN tester_strategy_versions AS v ON v.id = d.version_id
    LEFT JOIN tester_strategies AS s ON s.id = d.strategy_id
    LEFT JOIN execution_permissions AS p ON p.deployment_id = d.id`;

function toDeployment(row: DeploymentRow): Deployment {
  let unpublished = false;
  if (row.strategy_definition) {
    try {
      unpublished = hashDefinition(assertValidStrategy(row.strategy_definition)) !== row.version_hash;
    } catch {
      unpublished = true;
    }
  }
  return {
    id: row.id,
    strategyId: row.strategy_id,
    versionId: row.version_id,
    name: row.name,
    instruments: row.instruments,
    mode: row.mode,
    status: row.status,
    pausedReason: row.paused_reason,
    paperStartingBalance: Number(row.paper_starting_balance),
    activatedAt: row.activated_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    lastRunAt: row.last_run_at?.toISOString() ?? null,
    brokerConnectionId: row.broker_connection_id,
    limits: row.approval
      ? {
          approval: row.approval,
          maxRiskPercent: Number(row.max_risk_percent),
          maxDailyLossPercent: Number(row.max_daily_loss_percent),
          maxOpenPositions: Number(row.max_open_positions),
          maxPerMarket: Number(row.max_per_market ?? 1),
          maxLeverage: Number(row.max_leverage),
        }
      : null,
    hasUnpublishedChanges: unpublished,
    entryTimeframe: row.entry_timeframe,
    propChallenge: row.prop_challenge ? normalizeChallengeSetup(row.prop_challenge) : null,
  };
}

export async function listDeployments(userId: string, db: Db = getPool()) {
  const result = await db.query<DeploymentRow>(
    `${SELECT_DEPLOYMENT} WHERE d.user_id = $1 AND d.status <> 'stopped' ORDER BY d.activated_at DESC`,
    [userId],
  );
  return result.rows.map(toDeployment);
}

export async function getDeployment(userId: string, id: string, db: Db = getPool()) {
  const result = await db.query<DeploymentRow>(`${SELECT_DEPLOYMENT} WHERE d.user_id = $1 AND d.id = $2`, [userId, id]);
  return result.rows[0] ? toDeployment(result.rows[0]) : null;
}

function checkInstruments(instruments: string[]) {
  if (
    !Array.isArray(instruments) ||
    instruments.length === 0 ||
    instruments.length > 4 ||
    new Set(instruments).size !== instruments.length ||
    instruments.some((symbol) => !isInstrumentSymbol(symbol))
  ) {
    throw new TesterError("Choose between one and four supported markets, each only once.", 400);
  }
}

type Venue = { mode: string; connectionId: string | null };

/** Markets already used by another of this user's deployments on the same account (broker account, paper or signals). */
async function conflictingMarkets(db: Db, userId: string, instruments: string[], exceptId: string | null, venue: Venue) {
  const result = await db.query<{ name: string; overlap: string[] }>(
    `SELECT name, ARRAY(SELECT unnest(instruments) INTERSECT SELECT unnest($2::text[])) AS overlap
       FROM strategy_deployments
      WHERE user_id = $1 AND status <> 'stopped' AND instruments && $2::text[]
        AND ($3::uuid IS NULL OR id <> $3::uuid)
        AND mode = $4 AND COALESCE(broker_connection_id::text, '') = $5`,
    [userId, instruments, exceptId, venue.mode, venue.mode === "broker" ? (venue.connectionId ?? "") : ""],
  );
  return result.rows;
}

/**
 * Orders still waiting for approval (or approved, not yet sent) belong to the
 * strategy as it was: on that account, running in broker mode. When that
 * changes they are cancelled, so approving one later cannot place it.
 */
/** Orders still waiting for approval (or approved, not yet sent) are cancelled: a paused strategy places nothing new. */
export async function cancelWaitingOrders(db: Db, deploymentId: string, reason: string) {
  await db.query(
    `UPDATE order_intents SET state = 'cancelled', error = $2, updated_at = now()
      WHERE deployment_id = $1 AND state IN ('pending_approval', 'approved')`,
    [deploymentId, reason.slice(0, 200)],
  );
}

async function recordEvent(
  db: Db,
  event: { deploymentId: string; userId: string; kind: string; fromVersionId?: string | null; toVersionId?: string | null; detail?: unknown },
) {
  await db.query(
    `INSERT INTO deployment_events (deployment_id, user_id, kind, from_version_id, to_version_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [event.deploymentId, event.userId, event.kind, event.fromVersionId ?? null, event.toVersionId ?? null, JSON.stringify(event.detail ?? {})],
  );
}

/** Runs `work` in a transaction that holds this user's deployment lock. */
async function withUserLock<T>(userId: string, work: (db: PoolClient) => Promise<T>, client?: PoolClient): Promise<T> {
  const db = client ?? (await getPool().connect());
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`deployments:${userId}`]);
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (!client) db.release();
  }
}

export async function activateDeployment(
  input: {
    userId: string;
    strategyId: string;
    instruments: string[];
    mode: DeploymentMode;
    maxActive: number;
    brokerConnectionId?: string;
    limits?: ExecutionLimits;
    /** The user's plan: a Pro-only preset's rules need "pro". */
    planId?: string;
    /** Saved strategies the plan keeps open; a locked strategy cannot be started. */
    allowance?: number | null;
    /** The owner trades any rules without a completed test. */
    skipTest?: boolean;
  },
  client?: PoolClient,
) {
  checkInstruments(input.instruments);
  if (!["signals", "paper", "broker"].includes(input.mode)) throw new TesterError("Choose signals only, paper trading or a broker account.", 400);
  if (input.mode === "broker") checkLimits(input.limits ?? DEFAULT_EXECUTION_LIMITS);

  return withUserLock(input.userId, async (db) => {
    const strategy = await db.query<{ name: string; definition: unknown }>(
      "SELECT name, definition FROM tester_strategies WHERE id = $1 AND user_id = $2",
      [input.strategyId, input.userId],
    );
    if (!strategy.rows[0]) throw new TesterError("That saved strategy was not found.", 404);
    await assertStrategyOpen(input.userId, input.strategyId, input.allowance, db);
    const definition = assertValidStrategy(strategy.rows[0].definition);
    const proOnly = input.planId ? presetPlanBlock(input.planId, definition) : null;
    if (proOnly) throw new TesterError(proOnly, 403);

    const running = await db.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM strategy_deployments WHERE user_id = $1 AND status = 'active'",
      [input.userId],
    );
    if (Number(running.rows[0]?.count ?? 0) >= input.maxActive) {
      throw new TesterError(
        `Your plan runs ${input.maxActive} ${input.maxActive === 1 ? "strategy" : "strategies"} at a time. Pause or stop one first.`,
        403,
      );
    }
    const conflicts = await conflictingMarkets(db, input.userId, input.instruments, null, { mode: input.mode, connectionId: input.mode === "broker" ? input.brokerConnectionId ?? null : null });
    if (conflicts.length > 0) {
      const detail = conflicts.map((row) => `${row.overlap.join(", ")} (in "${row.name}")`).join("; ");
      throw new TesterError(`These markets are already used by another strategy on the same ${input.mode === "broker" ? "broker account" : input.mode === "paper" ? "paper account" : "signals list"}: ${detail}. Pick another market or another broker account.`, 409);
    }

    const versionId = await upsertVersion(db, input.userId, input.strategyId, definition);
    if (input.mode === "broker") {
      const environment = await requireConnection(db, input.userId, input.brokerConnectionId);
      await requireCompletedTest(db, versionId, environment, input.skipTest);
      await requireGraduatedSize(db, input.userId, versionId, environment, (input.limits ?? DEFAULT_EXECUTION_LIMITS).maxRiskPercent, input.skipTest);
    }
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO strategy_deployments (user_id, strategy_id, version_id, name, instruments, mode, broker_connection_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [input.userId, input.strategyId, versionId, strategy.rows[0].name, input.instruments, input.mode, input.mode === "broker" ? input.brokerConnectionId : null],
    );
    const id = inserted.rows[0].id;
    if (input.mode === "broker") await savePermissions(db, input.userId, id, input.limits ?? DEFAULT_EXECUTION_LIMITS);
    await recordEvent(db, { deploymentId: id, userId: input.userId, kind: "activated", toVersionId: versionId, detail: { instruments: input.instruments, mode: input.mode } });
    const result = await db.query<DeploymentRow>(`${SELECT_DEPLOYMENT} WHERE d.id = $1`, [id]);
    return toDeployment(result.rows[0]);
  }, client);
}

export type DeploymentAction =
  | { action: "pause"; reason?: string }
  | { action: "resume" }
  | { action: "stop" }
  | { action: "publish" }
  | { action: "set_instruments"; instruments: string[] }
  | { action: "set_mode"; mode: DeploymentMode; brokerConnectionId?: string; limits?: ExecutionLimits }
  | { action: "set_limits"; limits: ExecutionLimits }
  | { action: "set_prop_challenge"; ruleset: PropRuleset | null }
  | { action: "next_phase" };

/**
 * Changes a deployment. "publish" switches it to the saved strategy's current
 * rules (a new version); open paper trades keep running to their own exits
 * under the rules they were opened with.
 */
export async function changeDeployment(
  userId: string,
  id: string,
  change: DeploymentAction,
  limits: { maxActive: number; planId?: string; allowance?: number | null; skipTest?: boolean },
  client?: PoolClient,
) {
  // Resuming or publishing a Pro-only preset needs Pro (a trial may have ended).
  const proBlock = (definition: unknown) => {
    const message = limits.planId ? presetPlanBlock(limits.planId, definition) : null;
    if (message) throw new TesterError(message, 403);
  };
  return withUserLock(userId, async (db) => {
    const current = await db.query<DeploymentRow>(`${SELECT_DEPLOYMENT} WHERE d.user_id = $1 AND d.id = $2 FOR UPDATE OF d`, [userId, id]);
    const row = current.rows[0];
    if (!row) throw new TesterError("That running strategy was not found.", 404);
    if (row.status === "stopped") throw new TesterError("This strategy has been stopped. Activate it again to restart it.", 409);

    switch (change.action) {
      case "pause": {
        if (row.status === "paused") break;
        await db.query("UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now() WHERE id = $1", [id, change.reason ?? "Paused by you"]);
        await cancelWaitingOrders(db, id, "The strategy was paused.");
        await recordEvent(db, { deploymentId: id, userId, kind: "paused", detail: { reason: change.reason ?? null } });
        break;
      }
      case "resume": {
        if (row.status === "active") break;
        if (row.strategy_id) await assertStrategyOpen(userId, row.strategy_id, limits.allowance, db);
        const version = await db.query<{ definition: unknown }>("SELECT definition FROM tester_strategy_versions WHERE id = $1", [row.version_id]);
        proBlock(version.rows[0]?.definition);
        const running = await db.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM strategy_deployments WHERE user_id = $1 AND status = 'active'",
          [userId],
        );
        if (Number(running.rows[0]?.count ?? 0) >= limits.maxActive) {
          throw new TesterError(`Your plan runs ${limits.maxActive} ${limits.maxActive === 1 ? "strategy" : "strategies"} at a time.`, 403);
        }
        await db.query("UPDATE strategy_deployments SET status = 'active', paused_reason = NULL, updated_at = now() WHERE id = $1", [id]);
        await recordEvent(db, { deploymentId: id, userId, kind: "resumed" });
        break;
      }
      case "stop": {
        await db.query("UPDATE strategy_deployments SET status = 'stopped', stopped_at = now(), updated_at = now() WHERE id = $1", [id]);
        await cancelWaitingOrders(db, id, "The strategy was stopped.");
        await recordEvent(db, { deploymentId: id, userId, kind: "stopped" });
        break;
      }
      case "publish": {
        if (!row.strategy_id || !row.strategy_definition) {
          throw new TesterError("The saved strategy behind this deployment was deleted, so there are no newer rules to publish.", 409);
        }
        await assertStrategyOpen(userId, row.strategy_id, limits.allowance, db);
        const definition = assertValidStrategy(row.strategy_definition);
        proBlock(definition);
        const versionId = await upsertVersion(db, userId, row.strategy_id, definition);
        if (row.mode === "broker" && versionId !== row.version_id) {
          const account = await db.query<{ environment: "practice" | "live" }>("SELECT environment FROM broker_connections WHERE id = $1", [row.broker_connection_id]);
          const environment = account.rows[0]?.environment ?? "live";
          await requireCompletedTest(db, versionId, environment, limits.skipTest);
          // New rules start again at the small live size: they have not been forward tested.
          await requireGraduatedSize(db, userId, versionId, environment, Number(row.max_risk_percent ?? 0), limits.skipTest);
        }
        if (versionId !== row.version_id) {
          await db.query(
            "UPDATE strategy_deployments SET version_id = $2, name = $3, updated_at = now() WHERE id = $1",
            [id, versionId, definition.meta.name],
          );
          await recordEvent(db, { deploymentId: id, userId, kind: "version_changed", fromVersionId: row.version_id, toVersionId: versionId });
        }
        break;
      }
      case "set_instruments": {
        checkInstruments(change.instruments);
        const conflicts = await conflictingMarkets(db, userId, change.instruments, id, { mode: row.mode, connectionId: row.broker_connection_id });
        if (conflicts.length > 0) {
          throw new TesterError(`Already used by another strategy on the same account: ${conflicts.map((c) => c.overlap.join(", ")).join(", ")}.`, 409);
        }
        await db.query("UPDATE strategy_deployments SET instruments = $2, updated_at = now() WHERE id = $1", [id, change.instruments]);
        await recordEvent(db, { deploymentId: id, userId, kind: "instruments_changed", detail: { from: row.instruments, to: change.instruments } });
        break;
      }
      case "set_mode": {
        if (!["signals", "paper", "broker"].includes(change.mode)) throw new TesterError("Choose signals only, paper trading or a broker account.", 400);
        if (change.mode === "broker") {
          checkLimits(change.limits ?? DEFAULT_EXECUTION_LIMITS);
          const environment = await requireConnection(db, userId, change.brokerConnectionId);
          await requireCompletedTest(db, row.version_id, environment, limits.skipTest);
          await requireGraduatedSize(db, userId, row.version_id, environment, (change.limits ?? DEFAULT_EXECUTION_LIMITS).maxRiskPercent, limits.skipTest);
          await savePermissions(db, userId, id, change.limits ?? DEFAULT_EXECUTION_LIMITS);
        }
        const moved = await conflictingMarkets(db, userId, row.instruments, id, { mode: change.mode, connectionId: change.mode === "broker" ? change.brokerConnectionId ?? null : null });
        if (moved.length > 0) {
          throw new TesterError(`Already used by another strategy on that account: ${moved.map((c) => c.overlap.join(", ")).join(", ")}.`, 409);
        }
        await db.query("UPDATE strategy_deployments SET mode = $2, broker_connection_id = $3, updated_at = now() WHERE id = $1", [
          id,
          change.mode,
          change.mode === "broker" ? change.brokerConnectionId : null,
        ]);
        // Broker to broker is a change of account; trades already open stay on the old one and are managed there.
        const accountChanged = row.mode === "broker" && change.mode === "broker" && row.broker_connection_id !== change.brokerConnectionId;
        if (accountChanged) await cancelWaitingOrders(db, id, "The strategy moved to another broker account.");
        else if (row.mode === "broker" && change.mode !== "broker") await cancelWaitingOrders(db, id, "The strategy stopped placing orders.");
        await recordEvent(db, {
          deploymentId: id,
          userId,
          kind: "mode_changed",
          detail: accountChanged ? { connection: { from: row.broker_connection_id, to: change.brokerConnectionId } } : { from: row.mode, to: change.mode },
        });
        break;
      }
      case "set_limits": {
        if (row.mode !== "broker") throw new TesterError("Limits apply to strategies trading through a broker.", 409);
        checkLimits(change.limits);
        const account = await db.query<{ environment: "practice" | "live" }>("SELECT environment FROM broker_connections WHERE id = $1", [row.broker_connection_id]);
        await requireGraduatedSize(db, userId, row.version_id, account.rows[0]?.environment ?? "live", change.limits.maxRiskPercent, limits.skipTest);
        await savePermissions(db, userId, id, change.limits);
        await recordEvent(db, { deploymentId: id, userId, kind: "mode_changed", detail: { limits: change.limits } });
        break;
      }
      case "set_prop_challenge": {
        if (change.ruleset === null) {
          await db.query("UPDATE strategy_deployments SET prop_challenge = NULL, updated_at = now() WHERE id = $1", [id]);
          await recordEvent(db, { deploymentId: id, userId, kind: "mode_changed", detail: { propChallenge: null } });
          break;
        }
        if (row.mode === "signals") throw new TesterError("Challenge Guard needs paper trading or a broker account: signals only places no trades.", 409);
        // The risk each trade really takes: the strategy's own, capped by a broker strategy's limit.
        const strategyRisk = Number(row.version_risk_percent ?? 1) || 1;
        const riskPct = row.mode === "broker" && row.max_risk_percent ? Math.min(strategyRisk, Number(row.max_risk_percent)) : strategyRisk;
        const setup = normalizeChallengeSetup({ ruleset: change.ruleset, phaseIndex: 0, riskPct, bufferPct: DEFAULT_BUFFER_PCT, startedAt: new Date().toISOString() });
        if (!setup) throw new TesterError("Those challenge rules could not be used.", 400);
        await db.query("UPDATE strategy_deployments SET prop_challenge = $2::jsonb, updated_at = now() WHERE id = $1", [id, JSON.stringify(setup)]);
        await recordEvent(db, { deploymentId: id, userId, kind: "mode_changed", detail: { propChallenge: { ruleset: setup.ruleset.id, riskPct } } });
        break;
      }
      case "next_phase": {
        const setup = row.prop_challenge ? normalizeChallengeSetup(row.prop_challenge) : null;
        if (!setup) throw new TesterError("This strategy is not running a challenge.", 409);
        if (setup.phaseIndex + 1 >= setup.ruleset.phases.length) throw new TesterError("This was the last phase of the challenge.", 409);
        const next = { ...setup, phaseIndex: setup.phaseIndex + 1, startedAt: new Date().toISOString() };
        await db.query("UPDATE strategy_deployments SET prop_challenge = $2::jsonb, updated_at = now() WHERE id = $1", [id, JSON.stringify(next)]);
        await recordEvent(db, { deploymentId: id, userId, kind: "mode_changed", detail: { propChallengePhase: next.phaseIndex } });
        break;
      }
      default:
        throw new TesterError("Unknown change.", 400);
    }
    const result = await db.query<DeploymentRow>(`${SELECT_DEPLOYMENT} WHERE d.id = $1`, [id]);
    return toDeployment(result.rows[0]);
  }, client);
}

export type DeploymentEvent = { id: string; kind: string; fromVersionId: string | null; toVersionId: string | null; detail: unknown; createdAt: string };

export async function listDeploymentEvents(userId: string, deploymentId: string, db: Db = getPool()): Promise<DeploymentEvent[]> {
  const result = await db.query<{ id: string; kind: string; from_version_id: string | null; to_version_id: string | null; detail: unknown; created_at: Date }>(
    `SELECT id::text, kind, from_version_id, to_version_id, detail, created_at
       FROM deployment_events WHERE user_id = $1 AND deployment_id = $2
      ORDER BY created_at DESC, id DESC LIMIT 100`,
    [userId, deploymentId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    fromVersionId: row.from_version_id,
    toVersionId: row.to_version_id,
    detail: row.detail,
    createdAt: row.created_at.toISOString(),
  }));
}

export type StrategySignal = {
  id: string;
  deploymentId: string;
  symbol: string;
  direction: "BUY" | "SELL";
  entryTimeframe: string;
  signalTime: string;
  generatedAt: string;
  entryReference: number;
  stopLoss: number;
  takeProfit: number | null;
  riskReward: number | null;
  status: "NEW" | "FILLED" | "SKIPPED";
  statusReason: string | null;
  paperTradeId: string | null;
};

export async function listStrategySignals(
  userId: string,
  { deploymentId, limit = 50 }: { deploymentId?: string; limit?: number } = {},
  db: Db = getPool(),
): Promise<StrategySignal[]> {
  const result = await db.query<{
    id: string; deployment_id: string; symbol: string; direction: "BUY" | "SELL"; entry_timeframe: string;
    signal_time: Date; generated_at: Date; entry_reference: string; stop_loss: string; take_profit: string | null;
    risk_reward: string | null; status: StrategySignal["status"]; status_reason: string | null; paper_trade_id: string | null;
  }>(
    `SELECT id, deployment_id, symbol, direction, entry_timeframe, signal_time, generated_at,
            entry_reference::text, stop_loss::text, take_profit::text, risk_reward::text,
            status, status_reason, paper_trade_id
       FROM strategy_signals
      WHERE user_id = $1 AND ($2::uuid IS NULL OR deployment_id = $2::uuid)
      ORDER BY generated_at DESC LIMIT $3`,
    [userId, deploymentId ?? null, Math.min(Math.max(limit, 1), 200)],
  );
  return result.rows.map((row) => ({
    id: row.id,
    deploymentId: row.deployment_id,
    symbol: row.symbol,
    direction: row.direction,
    entryTimeframe: row.entry_timeframe,
    signalTime: row.signal_time.toISOString(),
    generatedAt: row.generated_at.toISOString(),
    entryReference: Number(row.entry_reference),
    stopLoss: Number(row.stop_loss),
    takeProfit: row.take_profit === null ? null : Number(row.take_profit),
    riskReward: row.risk_reward === null ? null : Number(row.risk_reward),
    status: row.status,
    statusReason: row.status_reason,
    paperTradeId: row.paper_trade_id,
  }));
}

export type DeploymentPerformance = {
  closedTrades: number;
  openTrades: number;
  wins: number;
  netPnlUsd: number;
  avgR: number | null;
  financingUsd: number;
};

export type MarketCheck = {
  symbol: string;
  checkedAt: string;
  /** Start time of the candle that was checked. */
  candleTime: string | null;
  setup: { direction: "BUY" | "SELL"; entry: number; stop: number; target: number | null } | null;
  /** Why there is no setup, in words; null when there is one. */
  blockedBy: string | null;
  rules: { long: Array<{ rule: string; met: boolean }>; short: Array<{ rule: string; met: boolean }> };
};

/** The latest check of each market a strategy runs on (Technical Signals). */
export async function listMarketChecks(userId: string, deploymentId: string, db: Db = getPool()): Promise<MarketCheck[]> {
  const result = await db.query<{
    symbol: string; checked_at: Date; candle_time: Date | null; direction: "BUY" | "SELL" | null;
    entry_price: string | null; stop_price: string | null; target_price: string | null; blocked_by: string | null;
    rules: MarketCheck["rules"] | null;
  }>(
    `SELECT c.symbol, c.checked_at, c.candle_time, c.direction, c.entry_price::text, c.stop_price::text, c.target_price::text, c.blocked_by, c.rules
       FROM strategy_market_checks AS c JOIN strategy_deployments AS d ON d.id = c.deployment_id
      WHERE c.deployment_id = $1 AND d.user_id = $2 AND c.symbol = ANY(d.instruments)
      ORDER BY c.symbol`,
    [deploymentId, userId],
  );
  return result.rows.map((row) => ({
    symbol: row.symbol,
    checkedAt: row.checked_at.toISOString(),
    candleTime: row.candle_time?.toISOString() ?? null,
    setup:
      row.direction && row.entry_price !== null && row.stop_price !== null
        ? { direction: row.direction, entry: Number(row.entry_price), stop: Number(row.stop_price), target: row.target_price === null ? null : Number(row.target_price) }
        : null,
    blockedBy: row.blocked_by,
    rules: { long: row.rules?.long ?? [], short: row.rules?.short ?? [] },
  }));
}

/**
 * What a forward-test report compares: the pooled result of the latest test of
 * the version that is running, and the R of each of that version's closed live
 * trades, oldest first. An edited strategy starts a fresh comparison.
 */
export async function forwardTestInputs(userId: string, deploymentId: string, db: Db = getPool()) {
  const result = await db.query<{ pooled: Record<string, number | null> | null; live_r: string[] | null; manual_r: string[] | null }>(
    // "By you" = closed by the person (or the kill switch), not by the strategy's own rules. A paper trade the
    // rules closed always has an exit reason, so a paper trade without one was closed by hand.
    `WITH trades AS (
       SELECT t.pnl_usd / NULLIF(t.risk_usd, 0) AS r, t.closed_at,
              (t.exit_reason IS NULL OR lower(t.exit_reason) LIKE 'closed by you%') AS by_you
         FROM paper_trades AS t
        WHERE t.deployment_id = $1 AND t.version_id = (SELECT version_id FROM strategy_deployments WHERE id = $1) AND t.status = 'CLOSED'
       UNION ALL
       SELECT o.realized_pnl / NULLIF(o.risk_amount, 0), o.closed_at,
              (lower(coalesce(o.exit_reason, '')) IN ('closed by you', 'kill switch'))
         FROM order_intents AS o
        WHERE o.deployment_id = $1 AND o.version_id = (SELECT version_id FROM strategy_deployments WHERE id = $1) AND o.state = 'closed' AND o.realized_pnl IS NOT NULL
     )
     SELECT test.report->'pooled' AS pooled,
            ARRAY(SELECT r::text FROM trades WHERE r IS NOT NULL AND NOT by_you ORDER BY closed_at) AS live_r,
            ARRAY(SELECT r::text FROM trades WHERE r IS NOT NULL AND by_you ORDER BY closed_at) AS manual_r
       FROM strategy_deployments AS d
       LEFT JOIN LATERAL (
         -- A real test of these rules: not a robustness check, and one that produced a result.
         SELECT report FROM tester_runs
          WHERE version_id = d.version_id AND status = 'completed' AND settings->>'check' IS NULL AND report ? 'pooled'
          ORDER BY created_at DESC LIMIT 1
       ) AS test ON true
      WHERE d.id = $1 AND d.user_id = $2`,
    [deploymentId, userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const pooled = row.pooled;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    backtest: pooled
      ? {
          trades: number(pooled.trades),
          avgR: number(pooled.avgR),
          stdR: number(pooled.stdR),
          ciLowR: number(pooled.ciLowR),
          ciHighR: number(pooled.ciHighR),
          winRatePct: number(pooled.winRatePct),
          profitFactor: number(pooled.profitFactor),
        }
      : null,
    liveR: (row.live_r ?? []).map(Number).filter(Number.isFinite),
    /** Closed by the person (or the kill switch) rather than by the rules: reported apart from the comparison. */
    manualR: (row.manual_r ?? []).map(Number).filter(Number.isFinite),
  };
}

/** Live paper results for each deployment, in R so they compare with backtests. */
export async function deploymentPerformance(userId: string, db: Db = getPool()): Promise<Record<string, DeploymentPerformance>> {
  const result = await db.query<{
    deployment_id: string; closed: string; open: string; wins: string; net: string | null; avg_r: string | null; financing: string | null;
  }>(
    `SELECT deployment_id,
            COUNT(*) FILTER (WHERE status = 'CLOSED')::text AS closed,
            COUNT(*) FILTER (WHERE status = 'OPEN')::text AS open,
            COUNT(*) FILTER (WHERE status = 'CLOSED' AND pnl_usd > 0)::text AS wins,
            SUM(pnl_usd) FILTER (WHERE status = 'CLOSED')::text AS net,
            AVG(pnl_usd / NULLIF(risk_usd, 0)) FILTER (WHERE status = 'CLOSED')::text AS avg_r,
            SUM(financing_usd) FILTER (WHERE status = 'CLOSED')::text AS financing
       FROM paper_trades
      WHERE session_id = $1 AND deployment_id IS NOT NULL
      GROUP BY deployment_id`,
    [userId],
  );
  return Object.fromEntries(
    result.rows.map((row) => [
      row.deployment_id,
      {
        closedTrades: Number(row.closed),
        openTrades: Number(row.open),
        wins: Number(row.wins),
        netPnlUsd: Number(row.net ?? 0),
        avgR: row.avg_r === null ? null : Number(row.avg_r),
        financingUsd: Number(row.financing ?? 0),
      },
    ]),
  );
}

/** The exact rules of a stored version, if it belongs to this user. */
export async function getVersionDefinition(userId: string, versionId: string, db: Db = getPool()) {
  const result = await db.query<{ definition: unknown }>(
    "SELECT definition FROM tester_strategy_versions WHERE id = $1 AND user_id = $2",
    [versionId, userId],
  );
  return result.rows[0]?.definition ?? null;
}
