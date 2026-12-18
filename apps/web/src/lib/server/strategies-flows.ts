import type { AuthUser } from "@trademind/api/lib/auth";
import { forwardTestReport } from "@trademind/shared/strategy-runner/forward-report";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { getPool } from "@trademind/api/lib/market-data-store";
import {
  activateDeployment,
  changeDeployment,
  deploymentPerformance,
  getDeployment,
  forwardEvidence,
  forwardTestInputs,
  getVersionDefinition,
  listMarketChecks,
  listDeploymentEvents,
  listDeployments,
  listStrategySignals,
  type Deployment,
  type DeploymentAction,
  type DeploymentPerformance,
  type ExecutionLimits,
} from "@trademind/api/lib/strategy-runner/deployments-store";
import { recordConsent } from "@trademind/api/lib/consent/store";
import { liveTradingBlock } from "@trademind/api/lib/execution/service";
import { LIVE_TRADING_AGREEMENT_VERSION } from "@trademind/shared/execution/agreement";
import { getStrategy, hashDefinition, latestTestsByStrategy, listStrategies, lockedStrategyIds, planLockMessage, type LatestTest } from "@trademind/api/lib/tester-store";
import { assertValidStrategy } from "@trademind/shared/strategy-dsl/schema";
import { track } from "@trademind/api/lib/analytics/track";
import { EVENTS } from "@trademind/shared/analytics/events";
import type { FlowResult } from "./account-flows";
import { marketAccessFor } from "./market-access";
import { normalizeRuleset, propRuleset } from "@trademind/shared/prop/rulesets";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import type { ChallengeState } from "@trademind/shared/prop/guard";
import { loadChallengeState } from "@trademind/api/lib/prop/guard-store";
import { graduationStatus } from "@trademind/shared/strategy-runner/graduation";
import { healthCurve, strategyHealth, type HealthPoint, type StrategyHealth } from "@trademind/shared/strategy-runner/health";

// My strategies: saved strategies, what is running, and the changes users make
// to what is running. Plain functions of (user, input, dependencies).

export type StrategyStatus = "draft" | "tested" | "signals" | "paper" | "broker" | "paused";

/**
 * One word for where a strategy is: running (signals or paper) or paused takes
 * priority; otherwise "tested" only when its *current* rules were tested.
 */
export function strategyStatus(input: {
  currentHash: string | null;
  latestTest: Pick<LatestTest, "versionHash"> | null;
  deployment: Pick<Deployment, "status" | "mode"> | null;
}): StrategyStatus {
  if (input.deployment?.status === "paused") return "paused";
  if (input.deployment?.status === "active") return input.deployment.mode;
  if (input.latestTest && input.currentHash && input.latestTest.versionHash === input.currentHash) return "tested";
  return "draft";
}

export type StrategiesDeps = {
  listStrategies: typeof listStrategies;
  listDeployments: typeof listDeployments;
  latestTests: typeof latestTestsByStrategy;
  performance: typeof deploymentPerformance;
  /** Saved strategies the plan has locked (optional: older callers and tests leave it out). */
  lockedIds?: typeof lockedStrategyIds;
  activate: (input: Parameters<typeof activateDeployment>[0]) => ReturnType<typeof activateDeployment>;
  change: (userId: string, id: string, change: DeploymentAction, limits: { maxActive: number; planId?: string; allowance?: number | null; skipTest?: boolean }) => ReturnType<typeof changeDeployment>;
  getDeployment: typeof getDeployment;
  events: typeof listDeploymentEvents;
  signals: typeof listStrategySignals;
  /** Where each prop challenge stands (optional: older callers and tests leave it out). */
  challengeStates?: (deployments: Deployment[]) => Promise<Record<string, ChallengeState>>;
  deploymentTrades: (userId: string, deploymentId: string) => Promise<DeploymentTrade[]>;
  forwardTrades: (userId: string) => Promise<ForwardTestTrade[]>;
  forwardTestInputs: typeof forwardTestInputs;
  marketChecks: typeof listMarketChecks;
  marketAccess: typeof marketAccessFor;
  versionDefinition: typeof getVersionDefinition;
  getStrategy: typeof getStrategy;
  /** The environment of a user's connection, or null when it is not theirs. */
  connectionEnvironment: (userId: string, connectionId: string) => Promise<"practice" | "live" | null>;
  liveBlock: (userId: string, environment: "practice" | "live") => Promise<string | null>;
  acceptLiveAgreement: (userId: string) => Promise<void>;
};

export { LIVE_TRADING_AGREEMENT } from "@trademind/shared/execution/agreement";

export type DeploymentTrade = {
  id: string;
  symbol: string;
  side: "Long" | "Short";
  sizeLots: number;
  entry: number;
  stop: number;
  target: number | null;
  current: number;
  status: "OPEN" | "CLOSED";
  pnl: number;
  riskUsd: number | null;
  exitReason: string | null;
  openedAt: string;
  closedAt: string | null;
};

/** A strategy's paper trade with the strategy it belongs to (Positions lists them all). */
export type ForwardTestTrade = DeploymentTrade & { deploymentId: string; strategyName: string };

type TradeRow = {
  id: string; symbol: string; side: "Long" | "Short"; size_lots: string; entry_price: string; stop_price: string;
  target_price: string | null; current_price: string; status: "OPEN" | "CLOSED"; pnl_usd: string; risk_usd: string | null;
  exit_reason: string | null; opened_at: Date; closed_at: Date | null;
};

const toTrade = (row: TradeRow): DeploymentTrade => ({
  id: row.id,
  symbol: row.symbol,
  side: row.side,
  sizeLots: Number(row.size_lots),
  entry: Number(row.entry_price),
  stop: Number(row.stop_price),
  target: row.target_price === null ? null : Number(row.target_price),
  current: Number(row.current_price),
  status: row.status,
  pnl: Number(row.pnl_usd),
  riskUsd: row.risk_usd === null ? null : Number(row.risk_usd),
  exitReason: row.exit_reason,
  openedAt: row.opened_at.toISOString(),
  closedAt: row.closed_at?.toISOString() ?? null,
});

/** Every paper trade the user's strategies opened: all open ones, and the latest 100 closed. */
async function listForwardTestTrades(userId: string): Promise<ForwardTestTrade[]> {
  const result = await getPool().query<TradeRow & { deployment_id: string; strategy_name: string }>(
    `SELECT * FROM (
       (SELECT t.id, t.symbol, t.side, t.size_lots::text, t.entry_price::text, t.stop_price::text, t.target_price::text,
               t.current_price::text, t.status, t.pnl_usd::text, t.risk_usd::text, t.exit_reason, t.opened_at, t.closed_at,
               t.deployment_id, d.name AS strategy_name
          FROM paper_trades AS t JOIN strategy_deployments AS d ON d.id = t.deployment_id
         WHERE t.session_id = $1 AND t.status = 'OPEN')
       UNION ALL
       (SELECT t.id, t.symbol, t.side, t.size_lots::text, t.entry_price::text, t.stop_price::text, t.target_price::text,
               t.current_price::text, t.status, t.pnl_usd::text, t.risk_usd::text, t.exit_reason, t.opened_at, t.closed_at,
               t.deployment_id, d.name AS strategy_name
          FROM paper_trades AS t JOIN strategy_deployments AS d ON d.id = t.deployment_id
         WHERE t.session_id = $1 AND t.status = 'CLOSED'
         ORDER BY t.closed_at DESC LIMIT 100)
     ) AS trades ORDER BY opened_at DESC`,
    [userId],
  );
  return result.rows.map((row) => ({ ...toTrade(row), deploymentId: row.deployment_id, strategyName: row.strategy_name }));
}

async function listDeploymentTrades(userId: string, deploymentId: string): Promise<DeploymentTrade[]> {
  const result = await getPool().query<TradeRow>(
    `SELECT id, symbol, side, size_lots::text, entry_price::text, stop_price::text, target_price::text,
            current_price::text, status, pnl_usd::text, risk_usd::text, exit_reason, opened_at, closed_at
       FROM paper_trades WHERE session_id = $1 AND deployment_id = $2
      ORDER BY opened_at DESC LIMIT 200`,
    [userId, deploymentId],
  );
  return result.rows.map(toTrade);
}

export const realStrategiesDeps: StrategiesDeps = {
  listStrategies,
  listDeployments,
  latestTests: latestTestsByStrategy,
  performance: deploymentPerformance,
  lockedIds: lockedStrategyIds,
  activate: (input) => activateDeployment(input),
  change: (userId, id, change, limits) => changeDeployment(userId, id, change, limits),
  getDeployment,
  events: listDeploymentEvents,
  signals: listStrategySignals,
  async challengeStates(deployments) {
    const states: Record<string, ChallengeState> = {};
    const now = new Date();
    for (const deployment of deployments) {
      if (!deployment.propChallenge || deployment.status === "stopped") continue;
      const loaded = await loadChallengeState(getPool(), deployment.id, deployment.propChallenge, now);
      if (loaded) states[deployment.id] = loaded.state;
    }
    return states;
  },
  deploymentTrades: listDeploymentTrades,
  forwardTrades: listForwardTestTrades,
  forwardTestInputs,
  marketChecks: listMarketChecks,
  marketAccess: marketAccessFor,
  versionDefinition: getVersionDefinition,
  getStrategy,
  async connectionEnvironment(userId, connectionId) {
    const result = await getPool().query<{ environment: "practice" | "live" }>(
      "SELECT environment FROM broker_connections WHERE id = $1 AND user_id = $2 AND status = 'active'",
      [connectionId, userId],
    );
    return result.rows[0]?.environment ?? null;
  },
  liveBlock: (userId, environment) => liveTradingBlock(getPool(), userId, environment),
  acceptLiveAgreement: (userId) =>
    recordConsent(userId, "live_trading", { version: LIVE_TRADING_AGREEMENT_VERSION, granted: true }, { source: "strategy-activation" }),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseLimits(value: unknown): ExecutionLimits | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const number = (key: string) => (typeof input[key] === "number" && Number.isFinite(input[key]) ? (input[key] as number) : NaN);
  return {
    approval: input.approval === "auto" ? "auto" : "approve_each",
    maxRiskPercent: number("maxRiskPercent"),
    maxDailyLossPercent: number("maxDailyLossPercent"),
    maxOpenPositions: number("maxOpenPositions"),
    // Older clients do not send it: one trade per market, as in the backtest.
    maxPerMarket: input.maxPerMarket === undefined ? 1 : number("maxPerMarket"),
    maxLeverage: number("maxLeverage"),
  };
}

/**
 * Broker mode's extra gate: the connection must be the user's; live accounts
 * need Pro, two-step sign-in, the live switch and the signed agreement.
 */
async function brokerGate(user: AuthUser, input: Record<string, unknown>, deps: StrategiesDeps): Promise<FlowResult | { connectionId: string; limits: ExecutionLimits }> {
  const connectionId = typeof input.brokerConnectionId === "string" && UUID.test(input.brokerConnectionId) ? input.brokerConnectionId : null;
  if (!connectionId) return { status: 400, body: { error: "Choose the broker account to trade." } };
  const limits = parseLimits(input.limits);
  if (!limits) return { status: 400, body: { error: "Set the limits for this strategy." } };
  const environment = await deps.connectionEnvironment(user.id, connectionId);
  if (!environment) return { status: 409, body: { error: "That broker connection is not working. Reconnect it in Settings." } };
  if (environment === "live") {
    if (user.plan !== "pro") return { status: 403, body: { error: "Trading a live account is part of the Pro plan." } };
    if (input.acceptLiveAgreement === true) await deps.acceptLiveAgreement(user.id);
    const blocked = await deps.liveBlock(user.id, environment);
    if (blocked) return { status: 403, body: { error: blocked, code: "LIVE_BLOCKED" } };
  }
  return { connectionId, limits };
}

function safeHash(definition: unknown) {
  try {
    return hashDefinition(assertValidStrategy(definition, { crossMarket: true }));
  } catch {
    return null;
  }
}

export type StrategyRow = {
  id: string;
  name: string;
  entryTimeframe: string | null;
  updatedAt: string;
  status: StrategyStatus;
  latestTest: LatestTest | null;
  /** The latest test was of older rules than the ones saved now. */
  testOutdated: boolean;
  deployment: Deployment | null;
  performance: DeploymentPerformance | null;
  /** Why the strategy is locked by the plan (a trial ended, say); it cannot be opened, tested or run. */
  locked: string | null;
};

/** Every paper trade the user's strategies have opened, for the Positions page. */
export async function forwardTradesFlow(user: AuthUser, deps = realStrategiesDeps): Promise<FlowResult> {
  return { status: 200, body: { trades: await deps.forwardTrades(user.id) } };
}

/** Health of each running or paused strategy; Pro also gets the live-versus-test chart. */
async function healthByDeployment(user: AuthUser, deployments: Deployment[], withCurve: boolean, deps: StrategiesDeps) {
  const health: Record<string, StrategyHealth & { curve?: HealthPoint[] }> = {};
  if (!deps.forwardTestInputs) return health;
  for (const deployment of deployments) {
    if (deployment.status === "stopped") continue;
    // The health light is extra information: if it cannot be worked out, the page still loads without it.
    const inputs = await deps.forwardTestInputs(user.id, deployment.id).catch((error) => {
      console.error("Strategy health could not be calculated.", error);
      return undefined;
    });
    if (inputs === undefined) continue;
    const backtest = inputs?.backtest ?? null;
    const liveR = inputs?.liveR ?? [];
    health[deployment.id] = { ...strategyHealth(backtest, liveR, deployment, inputs?.manualR ?? []), ...(withCurve ? { curve: healthCurve(backtest, liveR) } : {}) };
  }
  return health;
}

export async function overviewFlow(user: AuthUser, deps = realStrategiesDeps): Promise<FlowResult> {
  const { limits, planId } = getEntitlements(user);
  const [strategies, deployments, tests, performance] = await Promise.all([
    deps.listStrategies(user.id),
    deps.listDeployments(user.id),
    deps.latestTests(user.id),
    deps.performance(user.id),
  ]);
  const locked = (await deps.lockedIds?.(user.id, limits.savedStrategies)) ?? new Set<string>();
  const challenges = (await deps.challengeStates?.(deployments)) ?? {};
  const health = await healthByDeployment(user, deployments, planId === "pro", deps);
  const byStrategy = new Map(deployments.filter((d) => d.strategyId).map((d) => [d.strategyId!, d]));
  const rows: StrategyRow[] = strategies.map((strategy) => {
    const currentHash = safeHash(strategy.definition);
    const latestTest = tests[strategy.id] ?? null;
    const deployment = byStrategy.get(strategy.id) ?? null;
    const definition = strategy.definition as { entryTimeframe?: unknown };
    return {
      id: strategy.id,
      name: strategy.name,
      entryTimeframe: typeof definition?.entryTimeframe === "string" ? definition.entryTimeframe : null,
      updatedAt: strategy.updatedAt,
      status: strategyStatus({ currentHash, latestTest, deployment }),
      latestTest,
      testOutdated: Boolean(latestTest && currentHash && latestTest.versionHash !== currentHash),
      deployment,
      performance: deployment ? performance[deployment.id] ?? null : null,
      locked: locked.has(strategy.id) ? planLockMessage(limits.savedStrategies) : null,
    };
  });
  // Deployments whose saved strategy was deleted still run and are listed on their own.
  const orphaned = deployments.filter((d) => !d.strategyId || !strategies.some((s) => s.id === d.strategyId));
  return {
    status: 200,
    body: {
      strategies: rows,
      orphanedDeployments: orphaned.map((deployment) => ({ deployment, performance: performance[deployment.id] ?? null })),
      challenges,
      propChallenge: limits.propChallenge,
      health,
      healthChart: planId === "pro",
      limits: {
        activeDeployments: limits.activeDeployments,
        running: deployments.filter((d) => d.status === "active").length,
        savedStrategies: limits.savedStrategies,
      },
    },
  };
}

const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

const stringList = (value: unknown) => (Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : null);

export async function activateFlow(user: AuthUser, body: unknown, deps = realStrategiesDeps): Promise<FlowResult> {
  const input = asObject(body);
  const instruments = stringList(input.instruments);
  if (typeof input.strategyId !== "string" || !instruments) {
    return { status: 400, body: { error: "Choose a strategy and at least one market." } };
  }
  const mode = input.mode === "paper" ? "paper" : input.mode === "signals" ? "signals" : input.mode === "broker" ? "broker" : null;
  if (!mode) return { status: 400, body: { error: "Choose signals only, paper trading or a broker account." } };

  const { limits } = getEntitlements(user);
  const blocked = instruments.filter((symbol) => !limits.pairs.includes(symbol));
  if (blocked.length > 0) return { status: 403, body: { error: `Your plan does not include ${blocked.join(", ")}.` } };
  const access = await deps.marketAccess(user.id, instruments);
  if (!access.ok) return { status: access.status, body: { error: access.message, code: access.code } };

  let broker: { connectionId: string; limits: ExecutionLimits } | undefined;
  if (mode === "broker") {
    const gate = await brokerGate(user, input, deps);
    if ("status" in gate) return gate;
    broker = gate;
  }

  const deployment = await deps.activate({
    userId: user.id,
    strategyId: input.strategyId,
    instruments,
    mode,
    maxActive: limits.activeDeployments,
    planId: getEntitlements(user).planId,
    allowance: limits.savedStrategies,
    skipTest: user.role === "superadmin",
    brokerConnectionId: broker?.connectionId,
    limits: broker?.limits,
  });
  void track(user.id, EVENTS.strategyActivated, { mode, instruments });
  return { status: 201, body: { deployment } };
}

const ACTIONS = new Set(["pause", "resume", "stop", "publish", "set_instruments", "set_mode", "set_limits", "set_prop_challenge", "next_phase"]);

export async function changeFlow(user: AuthUser, id: string, body: unknown, deps = realStrategiesDeps): Promise<FlowResult> {
  const input = asObject(body);
  if (typeof input.action !== "string" || !ACTIONS.has(input.action)) {
    return { status: 400, body: { error: "Unknown change." } };
  }
  const { limits } = getEntitlements(user);
  let change: DeploymentAction;
  if (input.action === "set_instruments") {
    const instruments = stringList(input.instruments);
    if (!instruments) return { status: 400, body: { error: "Choose at least one market." } };
    const blocked = instruments.filter((symbol) => !limits.pairs.includes(symbol));
    if (blocked.length > 0) return { status: 403, body: { error: `Your plan does not include ${blocked.join(", ")}.` } };
    const access = await deps.marketAccess(user.id, instruments);
    if (!access.ok) return { status: access.status, body: { error: access.message, code: access.code } };
    change = { action: "set_instruments", instruments };
  } else if (input.action === "set_mode") {
    const mode = input.mode === "paper" ? "paper" : input.mode === "broker" ? "broker" : "signals";
    if (mode === "broker") {
      const gate = await brokerGate(user, input, deps);
      if ("status" in gate) return gate;
      change = { action: "set_mode", mode, brokerConnectionId: gate.connectionId, limits: gate.limits };
    } else {
      change = { action: "set_mode", mode };
    }
  } else if (input.action === "set_limits") {
    const parsed = parseLimits(input.limits);
    if (!parsed) return { status: 400, body: { error: "Set the limits for this strategy." } };
    change = { action: "set_limits", limits: parsed };
  } else if (input.action === "set_prop_challenge") {
    // { rulesetId: preset id } or { rulesetId: "custom", ruleset } to start; { rulesetId: null } to stop.
    if (input.rulesetId === null) {
      change = { action: "set_prop_challenge", ruleset: null };
    } else {
      if (limits.propChallenge !== "full") return { status: 403, body: { error: "Challenge Guard is part of Pro." } };
      const ruleset = input.rulesetId === "custom" ? normalizeRuleset(input.ruleset) : typeof input.rulesetId === "string" ? propRuleset(input.rulesetId) : null;
      if (!ruleset) return { status: 400, body: { error: "Choose a prop firm challenge." } };
      if (ruleset.venue === "futures") {
        return { status: 400, body: { error: "Challenge Guard works on accounts CorraTrade trades. Futures firms can only be simulated in the Strategy Tester." } };
      }
      change = { action: "set_prop_challenge", ruleset };
    }
  } else if (input.action === "next_phase") {
    change = { action: "next_phase" };
  } else if (input.action === "pause") {
    change = { action: "pause", reason: typeof input.reason === "string" ? input.reason.slice(0, 200) : undefined };
  } else {
    change = { action: input.action as "resume" | "stop" | "publish" };
  }
  const deployment = await deps.change(user.id, id, change, { maxActive: limits.activeDeployments, planId: getEntitlements(user).planId, allowance: limits.savedStrategies, skipTest: user.role === "superadmin" });
  if (change.action === "publish") void track(user.id, EVENTS.strategyPublished, {});
  if (change.action === "pause") void track(user.id, EVENTS.strategyPaused, {});
  return { status: 200, body: { deployment } };
}

export async function deploymentDetailFlow(user: AuthUser, id: string, deps = realStrategiesDeps): Promise<FlowResult> {
  const deployment = await deps.getDeployment(user.id, id);
  if (!deployment) return { status: 404, body: { error: "That running strategy was not found." } };
  const [events, signals, trades, performance, runningRules, saved, forward, checks] = await Promise.all([
    deps.events(user.id, id),
    deps.signals(user.id, { deploymentId: id, limit: 100 }),
    deps.deploymentTrades(user.id, id),
    deps.performance(user.id),
    deps.versionDefinition(user.id, deployment.versionId),
    deployment.strategyId ? deps.getStrategy(user.id, deployment.strategyId) : Promise.resolve(null),
    deps.forwardTestInputs(user.id, id),
    deps.marketChecks(user.id, id),
  ]);
  const challenge = deployment.propChallenge ? ((await deps.challengeStates?.([deployment])) ?? {})[deployment.id] ?? null : null;
  // A Pro-only preset's rules are not shown once the account is no longer on Pro.
  const { planId } = getEntitlements(user);
  const rulesLocked = presetPlanBlock(planId, runningRules) ?? presetPlanBlock(planId, saved?.definition);
  return {
    status: 200,
    body: {
      deployment,
      // Where its prop challenge stands (Challenge Guard), and whether the plan includes starting one.
      challenge,
      propChallenge: getEntitlements(user).limits.propChallenge,
      events,
      signals,
      trades,
      performance: performance[id] ?? null,
      // Both rule sets, so the page can show exactly what publishing would change.
      runningRules: rulesLocked ? null : runningRules,
      savedRules: rulesLocked ? null : saved?.definition ?? null,
      rulesLocked,
      // Live results against the test of the same rules.
      forwardTest: forward ? forwardTestReport(forward.backtest, forward.liveR) : null,
      // The newest candle's check of each market it runs on.
      checks,
    },
  };
}

export async function signalsFlow(user: AuthUser, deploymentId: string | null, deps = realStrategiesDeps): Promise<FlowResult> {
  const signals = await deps.signals(user.id, { deploymentId: deploymentId ?? undefined, limit: 100 });
  return { status: 200, body: { signals } };
}

/** Where a strategy's current rules stand on the way to live trading, for the run dialog. */
export async function graduationFlow(user: AuthUser, strategyId: string | null): Promise<FlowResult> {
  if (!strategyId) return { status: 400, body: { error: "Choose a strategy." } };
  const strategy = await getStrategy(user.id, strategyId);
  if (!strategy) return { status: 404, body: { error: "That saved strategy was not found." } };
  const pool = getPool();
  const version = await pool.query<{ id: string }>("SELECT id FROM tester_strategy_versions WHERE user_id = $1 AND definition_hash = $2", [user.id, hashDefinition(strategy.definition)]);
  const evidence = version.rows[0] ? await forwardEvidence(pool, user.id, version.rows[0].id) : { backtest: null, forwardR: [] };
  return { status: 200, body: { graduation: graduationStatus(evidence), exempt: user.role === "superadmin" } };
}
