// Real orders. Every broker-mode signal becomes an order intent and moves
// through one life cycle, written to execution_audit_log at each step:
//
//   pending_approval ─approve→ approved ─submit→ open ─close→ closed
//         │                        │          │
//      reject/expire            failed      (stop/target at the broker,
//                                             found by reconcile)
//
// Safeguards checked again at the moment of submission, with a fresh price:
// the kill switch, the approval window, live-trading requirements, the
// strategy's levels, the per-strategy limits and the account balance.
// Three failed submissions in a row pause every strategy on that connection.

import type { PoolClient } from "pg";
import { brokerTradingPause } from "../admin/platform";
import { isEnabled } from "@trademind/shared/flags";
import { planBrokerOrder } from "@trademind/shared/execution/plan";
import { accountCapBlock } from "@trademind/shared/execution/account-caps";
import { accountTotals, getAccountCaps } from "./account-caps";
import { convert } from "@trademind/shared/instruments/sizing";
import { getInstrument, type Instrument } from "@trademind/shared/instruments/registry";
import { consentCovers, currentConsents } from "../consent/store";
import { getPool } from "../market-data-store";
import { latestPairCloses, pairsForAccount } from "../market-data/conversion";
import { notify, type NotifyInput } from "../mail/notifications";
import { isTwoFactorEnabled } from "../two-factor/store";
import { openConnection, recordConnectionFailure, recordConnectionSuccess, type LiveConnection } from "../brokers/connections-store";
import { BrokerError } from "../brokers/types";
import { approvalButtons } from "../telegram/config";

type Db = Pick<PoolClient, "query">;

export const AUTO_PAUSE_AFTER_FAILURES = 3;

export type ExecutionDeps = {
  open: (connectionId: string, db: Db) => Promise<LiveConnection | null>;
  /** Latest closes of FX pairs, keyed by pair. */
  rates: (pairs: string[], db: Db) => Promise<Record<string, number>>;
  notify: (userId: string, input: NotifyInput, db: Db) => Promise<void>;
  now: () => Date;
};

export const realExecutionDeps: ExecutionDeps = {
  open: (id, db) => openConnection(id, db),
  rates: (pairs, db) => latestPairCloses(pairs, db),
  notify: (userId, input, db) => notify(userId, input, db),
  now: () => new Date(),
};

async function audit(db: Db, entry: { userId: string; intentId?: string | null; connectionId?: string | null; action: string; detail?: unknown }) {
  await db.query(
    "INSERT INTO execution_audit_log (user_id, intent_id, connection_id, action, detail) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [entry.userId, entry.intentId ?? null, entry.connectionId ?? null, entry.action, JSON.stringify(entry.detail ?? {})],
  );
}

const money = (value: number, currency: string) => `${value < 0 ? "−" : ""}${currency} ${Math.abs(value).toFixed(2)}`;
const priceText = (instrument: Instrument, value: number | null) => (value === null ? "None" : value.toFixed(instrument.priceDecimals));

/**
 * Whether a live (real-money) account may trade for this user right now.
 * Practice accounts always may. Returns the reason when not.
 */
export async function liveTradingBlock(db: Db, userId: string, environment: "practice" | "live"): Promise<string | null> {
  if (environment === "practice") return null;
  if (!isEnabled("liveExecution")) return "Live trading is not switched on for this service yet.";
  if (!(await isTwoFactorEnabled(userId, db))) return "Turn on two-step sign-in before trading a live account.";
  const consents = await currentConsents(userId, db);
  if (!consentCovers(consents.live_trading, 1)) return "Accept the live trading agreement before trading a live account.";
  return null;
}

type Permissions = {
  approval: "approve_each" | "auto";
  maxRiskPercent: number;
  maxDailyLossPercent: number;
  maxOpenPositions: number;
  maxPerMarket: number;
  maxLeverage: number;
};

async function permissionsFor(db: Db, deploymentId: string): Promise<Permissions> {
  const result = await db.query<{
    approval: Permissions["approval"]; max_risk_percent: string; max_daily_loss_percent: string; max_open_positions: number; max_per_market: number | null; max_leverage: string;
  }>(
    `SELECT approval, max_risk_percent::text, max_daily_loss_percent::text, max_open_positions, max_per_market, max_leverage::text
       FROM execution_permissions WHERE deployment_id = $1`,
    [deploymentId],
  );
  const row = result.rows[0];
  // A deployment without a row gets the safest defaults.
  return row
    ? {
        approval: row.approval,
        maxRiskPercent: Number(row.max_risk_percent),
        maxDailyLossPercent: Number(row.max_daily_loss_percent),
        maxOpenPositions: row.max_open_positions,
        maxPerMarket: row.max_per_market ?? 1,
        maxLeverage: Number(row.max_leverage),
      }
    : { approval: "approve_each", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxPerMarket: 1, maxLeverage: 10 };
}

/** The strategy's name for alerts; a deleted strategy falls back to a generic label. */
async function deploymentName(db: Db, deploymentId: string | null) {
  if (!deploymentId) return "Your strategy";
  const result = await db.query<{ name: string }>("SELECT name FROM strategy_deployments WHERE id = $1", [deploymentId]);
  return result.rows[0]?.name ?? "Your strategy";
}

/**
 * The strategy's open orders, and today's realized losses (UTC day) per
 * account currency. A strategy that moved between accounts can have losses
 * in more than one currency; they are converted before they are added up.
 */
async function exposure(db: Db, deploymentId: string, now: Date) {
  const [open, losses] = await Promise.all([
    db.query<{ open: string }>(
      `SELECT COUNT(*) FILTER (WHERE state IN ('approved', 'submitted', 'open'))::text AS open
         FROM order_intents WHERE deployment_id = $1`,
      [deploymentId],
    ),
    db.query<{ account_currency: string; loss: string | null }>(
      `SELECT account_currency, (-SUM(LEAST(realized_pnl, 0)))::text AS loss
         FROM order_intents
        WHERE deployment_id = $1 AND state = 'closed'
          AND closed_at >= date_trunc('day', $2::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        GROUP BY account_currency`,
      [deploymentId, now],
    ),
  ]);
  return {
    open: Number(open.rows[0]?.open ?? 0),
    losses: losses.rows.map((row) => ({ currency: row.account_currency, amount: Number(row.loss ?? 0) })).filter((row) => row.amount > 0),
  };
}

/** Pairs that can turn one currency into another, directly or through USD. */
function pairsBetween(from: string, to: string) {
  return [`${from}/${to}`, `${to}/${from}`, `${from}/USD`, `USD/${from}`, `${to}/USD`, `USD/${to}`];
}

/**
 * Today's losses in the account's currency. Losses made in another currency
 * (on an account the strategy has since left) are converted at the latest
 * stored rates. If one cannot be converted the result says why, and no
 * order is placed, rather than guessing against a risk limit.
 */
async function lossTodayIn(
  db: Db,
  accountCurrency: string,
  losses: Array<{ currency: string; amount: number }>,
  rates: Record<string, number>,
  deps: ExecutionDeps,
): Promise<{ ok: true; amount: number } | { ok: false; reason: string }> {
  const foreign = losses.filter((loss) => loss.currency !== accountCurrency);
  const allRates = foreign.length > 0
    ? { ...rates, ...(await deps.rates(foreign.flatMap((loss) => pairsBetween(loss.currency, accountCurrency)), db)) }
    : rates;
  let total = 0;
  for (const loss of losses) {
    try {
      total += convert(loss.amount, loss.currency, accountCurrency, allRates);
    } catch {
      return { ok: false, reason: `Today's losses in ${loss.currency} cannot be converted to ${accountCurrency}, so the daily loss limit cannot be checked. No order was placed.` };
    }
  }
  return { ok: true, amount: total };
}

/** What a strategy is told when it already has a trade on a market (the default of one per market). */
export const ONE_AT_A_TIME_REASON = "A trade on this market is already open or waiting for approval (one at a time, as in the backtest).";

/** What a strategy is told when the market is full under the user's "trades per market" limit. */
export function perMarketReason(maxPerMarket: number) {
  return maxPerMarket <= 1
    ? ONE_AT_A_TIME_REASON
    : `Already ${maxPerMarket} trades on this market open or waiting for approval, the most you allowed for this strategy.`;
}

/**
 * Whether the strategy already has as many orders on this market as the user
 * allows (`maxPerMarket`), counting those waiting for approval, approved,
 * being placed or open (other than `exceptId`). The default of one is how the
 * strategy was tested: entering again while the rules stay true stacks the
 * same bet, which the test never measured.
 */
async function marketFull(db: Db, deploymentId: string, symbol: string, maxPerMarket: number, exceptId: string | null = null) {
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM order_intents
      WHERE deployment_id = $1 AND symbol = $2 AND state IN ('pending_approval', 'approved', 'submitted', 'open')
        -- An approval that has run out no longer holds the market, even before the expire job marks it.
        AND (state <> 'pending_approval' OR expires_at IS NULL OR expires_at >= now())
        AND ($3::uuid IS NULL OR id <> $3::uuid)`,
    [deploymentId, symbol, exceptId],
  );
  return Number(result.rows[0]?.count ?? 0) >= Math.max(1, maxPerMarket);
}

/**
 * The reason a new trade would break the user's account-wide caps (daily loss
 * and open risk across every strategy on the account), or null. `balance` is
 * the account's balance as the broker just reported it.
 */
async function accountCapReason(db: Db, userId: string, connectionId: string, currency: string, newRisk: number, now: Date, balance: number, exceptId: string | null = null) {
  const caps = await getAccountCaps(userId, db);
  if (caps.maxDailyLossPercent === null && caps.maxOpenRiskPercent === null && caps.cooldownLosses == null) return null;
  const totals = await accountTotals(db, connectionId, currency, now, exceptId);
  return accountCapBlock({ caps, balance, newRisk, ...totals });
}

async function isHalted(db: Db, userId: string) {
  const result = await db.query<{ halted: boolean }>("SELECT trading_halted_at IS NOT NULL AS halted FROM auth_users WHERE id = $1", [userId]);
  return Boolean(result.rows[0]?.halted);
}

export type SignalForExecution = {
  signalId: string;
  deploymentId: string;
  deploymentName: string;
  userId: string;
  versionId: string;
  connectionId: string;
  instrument: Instrument;
  direction: "BUY" | "SELL";
  stopLoss: number;
  takeProfit: number | null;
  strategyRiskPercent: number;
  minRewardRisk?: number;
  /** When the approval window closes: the end of the next candle. */
  expiresAt: Date;
};

export type SignalOutcome = { status: "NEW" | "FILLED" | "SKIPPED"; reason: string; intentId?: string };

/** Called by the strategy runner for each fresh signal of a broker-mode deployment. */
export async function handleBrokerSignal(db: Db, signal: SignalForExecution, deps: ExecutionDeps = realExecutionDeps): Promise<SignalOutcome> {
  if (await isHalted(db, signal.userId)) return { status: "SKIPPED", reason: "Trading is stopped by your kill switch." };
  const platform = await brokerTradingPause(db);
  if (platform.paused) return { status: "SKIPPED", reason: `CorraTrade has paused all broker trading${platform.reason ? `: ${platform.reason}` : "."}` };
  const permissions = await permissionsFor(db, signal.deploymentId);
  if (await marketFull(db, signal.deploymentId, signal.instrument.symbol, permissions.maxPerMarket)) {
    return { status: "SKIPPED", reason: perMarketReason(permissions.maxPerMarket) };
  }
  const live = await deps.open(signal.connectionId, db);
  if (!live || live.view.status !== "active") return { status: "SKIPPED", reason: "The broker connection is not working. Reconnect it in Settings." };
  const blocked = await liveTradingBlock(db, signal.userId, live.view.environment);
  if (blocked) return { status: "SKIPPED", reason: blocked };
  const brokerSymbol = live.view.symbolMap[signal.instrument.symbol];
  if (!brokerSymbol) return { status: "SKIPPED", reason: `${signal.instrument.symbol} is not mapped to a symbol on this broker account.` };

  let plan;
  let accountBalance = 0;
  try {
    const [account, quote, rates, held] = await Promise.all([
      live.adapter.account(live.connection),
      live.adapter.quote(live.connection, brokerSymbol),
      deps.rates(pairsForAccount(signal.instrument.symbol, live.view.accountCurrency), db),
      exposure(db, signal.deploymentId, deps.now()),
    ]);
    accountBalance = account.balance;
    const lossToday = await lossTodayIn(db, account.currency, held.losses, rates, deps);
    if (!lossToday.ok) return { status: "SKIPPED", reason: lossToday.reason };
    plan = planBrokerOrder({
      instrument: signal.instrument,
      signal,
      quote,
      balance: account.balance,
      accountCurrency: account.currency,
      rates,
      strategyRiskPercent: signal.strategyRiskPercent,
      minRewardRisk: signal.minRewardRisk,
      limits: permissions,
      openPositions: held.open,
      lossToday: lossToday.amount,
    });
  } catch (error) {
    return { status: "SKIPPED", reason: error instanceof Error ? error.message : "The broker could not be reached." };
  }
  if (!plan.ok) return { status: "SKIPPED", reason: plan.reason };
  // The caps across all of the user's strategies on this account.
  const capBlock = await accountCapReason(db, signal.userId, signal.connectionId, live.view.accountCurrency, plan.riskAmount, deps.now(), accountBalance);
  if (capBlock) return { status: "SKIPPED", reason: capBlock };

  const state = permissions.approval === "auto" ? "approved" : "pending_approval";
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO order_intents
       (user_id, deployment_id, connection_id, signal_id, version_id, symbol, broker_symbol, direction, units,
        planned_entry, stop_loss, take_profit, risk_amount, account_currency, state, expires_at, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     ON CONFLICT (signal_id) DO NOTHING
     RETURNING id`,
    [
      signal.userId, signal.deploymentId, signal.connectionId, signal.signalId, signal.versionId, signal.instrument.symbol, brokerSymbol,
      signal.direction, plan.units, plan.entry, signal.stopLoss, signal.takeProfit, plan.riskAmount, live.view.accountCurrency,
      state, signal.expiresAt, state === "approved" ? deps.now() : null,
    ],
  );
  const intentId = inserted.rows[0]?.id;
  if (!intentId) return { status: "SKIPPED", reason: "This signal already has an order." };
  await audit(db, { userId: signal.userId, intentId, connectionId: signal.connectionId, action: "created", detail: { state, plan } });

  if (state === "pending_approval") {
    await deps.notify(signal.userId, {
      category: "trade_alerts",
      title: `Approve ${signal.direction === "BUY" ? "buy" : "sell"} ${signal.instrument.symbol}?`,
      body: `${signal.deploymentName} · risk ${money(plan.riskAmount, live.view.accountCurrency)} · until ${signal.expiresAt.toISOString().slice(11, 16)} UTC`,
      link: "/approvals",
      dedupeKey: `approval:${intentId}`,
      telegram: { buttons: approvalButtons(intentId) },
      email: {
        template: "trade-approval-request",
        variables: {
          strategyName: signal.deploymentName,
          side: signal.direction === "BUY" ? "buy" : "sell",
          isBuy: signal.direction === "BUY",
          instrument: signal.instrument.symbol,
          entry: priceText(signal.instrument, plan.entry),
          stopLoss: priceText(signal.instrument, signal.stopLoss),
          takeProfit: priceText(signal.instrument, signal.takeProfit),
          riskAmount: money(plan.riskAmount, live.view.accountCurrency),
          expiresAt: `${signal.expiresAt.toISOString().slice(11, 16)} UTC`,
          approveUrl: "/approvals",
        },
      },
    }, db);
    return { status: "NEW", reason: "Waiting for your approval.", intentId };
  }

  const submitted = await submitIntent(db, intentId, deps);
  return submitted.ok ? { status: "FILLED", reason: "Order placed at the broker.", intentId } : { status: "SKIPPED", reason: submitted.reason, intentId };
}

type IntentRow = {
  id: string; user_id: string; deployment_id: string | null; connection_id: string | null; symbol: string; broker_symbol: string;
  direction: "BUY" | "SELL"; units: string; planned_entry: string; stop_loss: string; take_profit: string | null; state: string;
  expires_at: Date | null; broker_position_id: string | null; account_currency: string; risk_amount: string; fill_price: string | null;
};

async function failIntent(db: Db, intent: IntentRow, message: string, deps: ExecutionDeps, brokerFailure: boolean, authFailure = false) {
  await db.query("UPDATE order_intents SET state = 'failed', error = $2, updated_at = now() WHERE id = $1", [intent.id, message.slice(0, 500)]);
  await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: "failed", detail: { message } });
  if (!brokerFailure || !intent.connection_id) return;
  const failures = await recordConnectionFailure(intent.connection_id, message, authFailure, db);
  if (authFailure) {
    await deps.notify(intent.user_id, {
      category: "account",
      title: "Your broker connection needs attention",
      body: message,
      link: "/settings#connections",
      dedupeKey: `broker-auth:${intent.connection_id}:${new Date().toISOString().slice(0, 10)}`,
      email: { template: "broker-connection-error", variables: { broker: "your broker", fixUrl: "/settings#connections" } },
    }, db);
  }
  if (failures >= AUTO_PAUSE_AFTER_FAILURES) await pauseConnectionStrategies(db, intent.user_id, intent.connection_id, `${failures} orders in a row failed. Last error: ${message}`, deps);
}

/** Pauses every running strategy on a connection and tells the user why. */
export async function pauseConnectionStrategies(db: Db, userId: string, connectionId: string, reason: string, deps: ExecutionDeps = realExecutionDeps) {
  const paused = await db.query<{ id: string; name: string }>(
    `UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now()
      WHERE broker_connection_id = $1 AND status = 'active' RETURNING id, name`,
    [connectionId, reason.slice(0, 300)],
  );
  for (const deployment of paused.rows) {
    // As a manual pause does: nothing waiting for approval goes out afterwards.
    await db.query(
      "UPDATE order_intents SET state = 'cancelled', error = $2, updated_at = now() WHERE deployment_id = $1 AND state IN ('pending_approval', 'approved')",
      [deployment.id, "The strategy was paused automatically."],
    );
    await db.query("INSERT INTO deployment_events (deployment_id, user_id, kind, detail) VALUES ($1, $2, 'auto_paused', $3::jsonb)", [deployment.id, userId, JSON.stringify({ reason })]);
    await deps.notify(userId, {
      category: "account",
      title: `${deployment.name} was paused`,
      body: reason,
      link: "/strategies",
      dedupeKey: `paused:${deployment.id}:${Date.now()}`,
      email: { template: "strategy-paused", variables: { strategyName: deployment.name, reason, manageUrl: "/strategies" } },
    }, db);
  }
}

/** Places an approved intent at the broker, re-checking everything with a fresh price first. */
export async function submitIntent(db: Db, intentId: string, deps: ExecutionDeps = realExecutionDeps): Promise<{ ok: true } | { ok: false; reason: string }> {
  // Claiming the row stops two submissions (a double click, two workers) racing.
  const claimed = await db.query<IntentRow>(
    "UPDATE order_intents SET state = 'submitted', updated_at = now() WHERE id = $1 AND state = 'approved' RETURNING *",
    [intentId],
  );
  const intent = claimed.rows[0];
  if (!intent) return { ok: false, reason: "This order is no longer waiting to be placed." };
  const instrument = getInstrument(intent.symbol);
  const now = deps.now();

  const refuse = async (reason: string, state: "cancelled" | "expired" = "cancelled") => {
    await db.query("UPDATE order_intents SET state = $2, error = $3, updated_at = now() WHERE id = $1", [intent.id, state, reason]);
    await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: state, detail: { reason } });
    return { ok: false as const, reason };
  };

  if (!instrument || !intent.connection_id || !intent.deployment_id) return refuse("The order is missing its market or connection.");
  if (intent.expires_at && intent.expires_at.getTime() < now.getTime()) return refuse("The entry window had passed.", "expired");
  if (await isHalted(db, intent.user_id)) return refuse("Trading is stopped by your kill switch.");
  if ((await brokerTradingPause(db)).paused) return refuse("CorraTrade has paused all broker trading.");
  // The strategy may have changed while this order waited: paused, stopped,
  // switched to signals or paper, or moved to another account. Then it is not sent.
  const owner = await db.query<{ status: string; mode: string; broker_connection_id: string | null }>(
    "SELECT status, mode, broker_connection_id FROM strategy_deployments WHERE id = $1",
    [intent.deployment_id],
  );
  const deployment = owner.rows[0];
  if (!deployment || deployment.status !== "active" || deployment.mode !== "broker") return refuse("The strategy is no longer running in broker mode.");
  if (deployment.broker_connection_id !== intent.connection_id) return refuse("The strategy moved to another broker account.");
  // Checked again here: another order on this market may have been placed
  // while this one waited for approval.
  const permissions = await permissionsFor(db, intent.deployment_id);
  if (await marketFull(db, intent.deployment_id, intent.symbol, permissions.maxPerMarket, intent.id)) return refuse(perMarketReason(permissions.maxPerMarket));
  const live = await deps.open(intent.connection_id, db);
  if (!live || live.view.status !== "active") return refuse("The broker connection is not working.");
  const blocked = await liveTradingBlock(db, intent.user_id, live.view.environment);
  if (blocked) return refuse(blocked);

  try {
    const strategy = await db.query<{ definition: { risk?: { riskPercent?: number }; filters?: { minRewardRisk?: number } } }>(
      "SELECT v.definition FROM order_intents AS i JOIN tester_strategy_versions AS v ON v.id = i.version_id WHERE i.id = $1",
      [intent.id],
    );
    const definition = strategy.rows[0]?.definition ?? {};
    const [account, quote, rates, held] = await Promise.all([
      live.adapter.account(live.connection),
      live.adapter.quote(live.connection, intent.broker_symbol),
      deps.rates(pairsForAccount(intent.symbol, live.view.accountCurrency), db),
      exposure(db, intent.deployment_id, now),
    ]);
    const lossToday = await lossTodayIn(db, account.currency, held.losses, rates, deps);
    if (!lossToday.ok) return refuse(lossToday.reason);
    const signal = { direction: intent.direction, stopLoss: Number(intent.stop_loss), takeProfit: intent.take_profit === null ? null : Number(intent.take_profit) };
    const plan = planBrokerOrder({
      instrument,
      signal,
      quote,
      balance: account.balance,
      accountCurrency: account.currency,
      rates,
      strategyRiskPercent: definition.risk?.riskPercent ?? 1,
      minRewardRisk: definition.filters?.minRewardRisk,
      limits: permissions,
      // This intent is itself counted as open; do not count it against itself.
      openPositions: Math.max(0, held.open - 1),
      lossToday: lossToday.amount,
    });
    if (!plan.ok) return refuse(plan.reason);
    const capBlock = await accountCapReason(db, intent.user_id, intent.connection_id, account.currency, plan.riskAmount, now, account.balance, intent.id);
    if (capBlock) return refuse(capBlock);

    await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: "submitting", detail: { quote, units: plan.units } });
    const fill = await live.adapter.placeMarketOrder(live.connection, {
      brokerSymbol: intent.broker_symbol,
      instrument,
      direction: intent.direction,
      units: plan.units,
      stopLoss: signal.stopLoss,
      takeProfit: signal.takeProfit,
      clientOrderId: intent.id,
    });
    // A broker that could not report the fill price yet: the planned entry stands in (reconcile records the close).
    if (!Number.isFinite(fill.fillPrice)) fill.fillPrice = plan.entry;
    if (!Number.isFinite(fill.filledUnits) || !(fill.filledUnits > 0)) fill.filledUnits = plan.units;
    await db.query(
      // planned_entry becomes the price the order was sized on as it was sent, so slippage
      // (fill against plan) measures the broker's execution, not time spent waiting for approval.
      `UPDATE order_intents SET state = 'open', broker_order_id = $2, broker_position_id = $3, fill_price = $4, filled_units = $5,
              units = $6, risk_amount = $7, filled_at = $8, planned_entry = $9, updated_at = now() WHERE id = $1`,
      [intent.id, fill.orderId, fill.positionId, fill.fillPrice, fill.filledUnits, plan.units, plan.riskAmount, now, plan.entry],
    );
    await recordConnectionSuccess(intent.connection_id, db);
    await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: "filled", detail: fill });
    const strategyName = await deploymentName(db, intent.deployment_id);
    await deps.notify(intent.user_id, {
      category: "trade_alerts",
      title: `${intent.direction === "BUY" ? "Bought" : "Sold"} ${intent.symbol} at ${priceText(instrument, fill.fillPrice)}`,
      body: `${strategyName} · ${live.view.label} · stop ${priceText(instrument, signal.stopLoss)}`,
      link: "/positions",
      dedupeKey: `filled:${intent.id}`,
      email: {
        template: "order-filled",
        variables: {
          side: intent.direction === "BUY" ? "Buy" : "Sell",
          isBuy: intent.direction === "BUY",
          instrument: intent.symbol,
          qty: `${fill.filledUnits} units`,
          fillPrice: priceText(instrument, fill.fillPrice),
          stopLoss: priceText(instrument, signal.stopLoss),
          takeProfit: priceText(instrument, signal.takeProfit),
          strategyName,
          broker: `${live.view.label} (${live.view.environment})`,
          positionUrl: "/positions",
        },
      },
    }, db);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await failIntent(db, intent, message, deps, error instanceof BrokerError, error instanceof BrokerError && error.code === "auth");
    return { ok: false, reason: message };
  }
}

/** The user's decision on a pending order. Approving places it immediately. */
export async function decideIntent(db: Db, userId: string, intentId: string, decision: "approve" | "reject", deps: ExecutionDeps = realExecutionDeps) {
  const next = decision === "approve" ? "approved" : "rejected";
  const updated = await db.query<{ id: string }>(
    "UPDATE order_intents SET state = $3, decided_at = now(), updated_at = now() WHERE id = $1 AND user_id = $2 AND state = 'pending_approval' RETURNING id",
    [intentId, userId, next],
  );
  if (!updated.rows[0]) return { ok: false as const, reason: "This order is no longer waiting for a decision." };
  await audit(db, { userId, intentId, action: decision === "approve" ? "approved" : "rejected" });
  if (decision === "reject") return { ok: true as const };
  return submitIntent(db, intentId, deps);
}

/** Closes an open order at the broker (strategy rule exit, time stop, weekend close or the user). */
export async function closeIntent(db: Db, intentId: string, reason: string, deps: ExecutionDeps = realExecutionDeps) {
  const result = await db.query<IntentRow>("SELECT * FROM order_intents WHERE id = $1 AND state = 'open'", [intentId]);
  const intent = result.rows[0];
  if (!intent || !intent.connection_id || !intent.broker_position_id) return { ok: false as const, reason: "This position is not open." };
  const live = await deps.open(intent.connection_id, db);
  if (!live) return { ok: false as const, reason: "The broker connection is not available." };
  try {
    const closed = await live.adapter.closePosition(live.connection, intent.broker_position_id, intent.broker_symbol);
    const details = await live.adapter.closedPosition(live.connection, intent.broker_position_id).catch(() => null);
    await markClosed(db, intent, { closePrice: details?.closePrice ?? closed.closePrice, realizedPnl: details?.realizedPnl ?? null, reason }, deps);
    return { ok: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: "close_failed", detail: { message, reason } });
    return { ok: false as const, reason: message };
  }
}

async function markClosed(db: Db, intent: IntentRow, outcome: { closePrice: number | null; realizedPnl: number | null; reason: string }, deps: ExecutionDeps) {
  const updated = await db.query(
    `UPDATE order_intents SET state = 'closed', close_price = $2, realized_pnl = $3, exit_reason = $4, closed_at = $5, updated_at = now()
      WHERE id = $1 AND state = 'open'`,
    [intent.id, outcome.closePrice, outcome.realizedPnl, outcome.reason, deps.now()],
  );
  if ((updated.rowCount ?? 0) === 0) return;
  await audit(db, { userId: intent.user_id, intentId: intent.id, connectionId: intent.connection_id, action: "closed", detail: outcome });
  const risk = Number(intent.risk_amount);
  const pnl = outcome.realizedPnl;
  const strategyName = await deploymentName(db, intent.deployment_id);
  await deps.notify(intent.user_id, {
    category: "trade_alerts",
    title: `${intent.symbol} closed${pnl === null ? "" : `: ${money(pnl, intent.account_currency)}`}`,
    body: `${strategyName} · ${outcome.reason}`,
    link: "/positions",
    dedupeKey: `broker-closed:${intent.id}`,
    email: {
      template: "position-closed",
      variables: {
        instrument: intent.symbol,
        pnl: pnl === null ? "See your broker statement" : money(pnl, intent.account_currency),
        isProfit: pnl !== null && pnl > 0,
        isLoss: pnl !== null && pnl < 0,
        rMultiple: pnl === null || !(risk > 0) ? "–" : `${pnl / risk >= 0 ? "+" : "−"}${Math.abs(pnl / risk).toFixed(2)}R`,
        exitReason: outcome.reason.toLowerCase(),
        strategyName,
        account: "Broker",
        tradeUrl: "/positions",
      },
    },
  }, db);
}

/**
 * The reconcile job: any open order whose position is gone at the broker was
 * closed there (stop, target, margin call or by hand) and is recorded as closed.
 */
export async function reconcileOpenOrders(db: Db, deps: ExecutionDeps = realExecutionDeps) {
  const connections = await db.query<{ connection_id: string }>(
    "SELECT DISTINCT connection_id FROM order_intents WHERE state = 'open' AND connection_id IS NOT NULL",
  );
  const summary = { connections: connections.rows.length, closed: 0, errors: 0 };
  for (const { connection_id: connectionId } of connections.rows) {
    const live = await deps.open(connectionId, db);
    if (!live) continue;
    try {
      const open = new Set((await live.adapter.listOpenPositions(live.connection)).map((position) => position.positionId));
      const intents = await db.query<IntentRow>("SELECT * FROM order_intents WHERE connection_id = $1 AND state = 'open'", [connectionId]);
      for (const intent of intents.rows) {
        if (!intent.broker_position_id || open.has(intent.broker_position_id)) continue;
        const details = await live.adapter.closedPosition(live.connection, intent.broker_position_id).catch(() => null);
        const stop = Number(intent.stop_loss);
        const target = intent.take_profit === null ? null : Number(intent.take_profit);
        const near = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= Math.abs(Number(intent.planned_entry) - stop) * 0.1;
        const reason = near(details?.closePrice ?? null, stop) ? "Stop" : near(details?.closePrice ?? null, target) ? "Target" : "Closed at the broker";
        await markClosed(db, intent, { closePrice: details?.closePrice ?? null, realizedPnl: details?.realizedPnl ?? null, reason }, deps);
        summary.closed += 1;
      }
      await recordConnectionSuccess(connectionId, db);
    } catch (error) {
      summary.errors += 1;
      const message = error instanceof Error ? error.message : String(error);
      await recordConnectionFailure(connectionId, message, error instanceof BrokerError && error.code === "auth", db);
    }
  }
  return summary;
}

/** Orders still waiting for approval after their window are expired. */
export async function expireApprovals(db: Db, now = new Date()) {
  const expired = await db.query<{ id: string; user_id: string }>(
    "UPDATE order_intents SET state = 'expired', updated_at = now() WHERE state = 'pending_approval' AND expires_at < $1 RETURNING id, user_id",
    [now],
  );
  for (const row of expired.rows) await audit(db, { userId: row.user_id, intentId: row.id, action: "expired" });
  return { expired: expired.rows.length };
}

/**
 * The kill switch. Stops every broker strategy, cancels waiting approvals and,
 * when asked, closes every open position the app opened.
 */
export async function haltTrading(db: Db, userId: string, { closePositions }: { closePositions: boolean }, deps: ExecutionDeps = realExecutionDeps) {
  await db.query("UPDATE auth_users SET trading_halted_at = COALESCE(trading_halted_at, now()) WHERE id = $1", [userId]);
  await db.query(
    `UPDATE strategy_deployments SET status = 'paused', paused_reason = 'Stopped by your kill switch.', updated_at = now()
      WHERE user_id = $1 AND status = 'active' AND mode = 'broker'`,
    [userId],
  );
  const cancelled = await db.query("UPDATE order_intents SET state = 'cancelled', error = 'Kill switch', updated_at = now() WHERE user_id = $1 AND state IN ('pending_approval', 'approved') ", [userId]);
  await audit(db, { userId, action: "kill_switch", detail: { closePositions } });
  const result = { cancelled: cancelled.rowCount ?? 0, closed: 0, closeFailures: [] as string[] };
  if (closePositions) {
    const open = await db.query<{ id: string; symbol: string }>("SELECT id, symbol FROM order_intents WHERE user_id = $1 AND state = 'open'", [userId]);
    for (const intent of open.rows) {
      const closed = await closeIntent(db, intent.id, "Kill switch", deps);
      if (closed.ok) result.closed += 1;
      else result.closeFailures.push(`${intent.symbol}: ${closed.reason}`);
    }
  }
  return result;
}

export async function resumeTrading(db: Db, userId: string) {
  await db.query("UPDATE auth_users SET trading_halted_at = NULL WHERE id = $1", [userId]);
  await audit(db, { userId, action: "kill_switch_released" });
}

export async function tradingHalted(userId: string, db: Db = getPool()) {
  return isHalted(db, userId);
}
