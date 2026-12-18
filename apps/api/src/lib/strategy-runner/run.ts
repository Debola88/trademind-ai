// The strategy runner: every active deployment, on every market it watches,
// evaluated on the newest closed candle with the same interpreter and exit
// rules as the backtest. Runs as the "run-strategies" background job after
// each market-data refresh.
//
// Per deployment and market, in this order:
//   1. Open paper trades are walked through every candle closed since the last
//      run and closed by stop, target, rule exit, time stop or weekend close.
//   2. The newest closed candle is checked for an entry. A signal is stored
//      once (the unique key makes retries harmless). In paper mode a trade is
//      opened at the live price if the levels still hold.
//
// The runner never acts on a candle that closed more than one candle ago, so a
// late or catching-up run records the signal but does not trade on stale data.

import type { PoolClient } from "pg";
import { compileStrategy, type CompiledStrategy, type DslCandle, type PreparedStrategy } from "@trademind/shared/strategy-dsl/interpreter";
import { getInstrument, type Instrument } from "@trademind/shared/instruments/registry";
import { isMarketOpen } from "@trademind/shared/instruments/trading-hours";
import { evaluateLatestSignal, paperTradePnl, planPaperEntry, walkOpenTrade } from "@trademind/shared/strategy-runner/live";
import { isCurrentQuoteFresh } from "@trademind/shared/trade-plan-window";
import { candleSource, marketCandleRetentionLimits, type MarketTimeframe } from "../market-data-store";
import { latestConversionRates } from "../market-data/conversion";
import { fetchProviderQuote, type ProviderQuote } from "../market-data/providers";
import { notify, type NotifyInput } from "../mail/notifications";
import { closeIntent, handleBrokerSignal, type SignalForExecution, type SignalOutcome } from "../execution/service";
import { applyChallengeGuard } from "../prop/guard-store";

type Db = Pick<PoolClient, "query">;

const STORED_TIMEFRAME: Record<string, MarketTimeframe> = { M15: "15min", H1: "1h", H4: "4h", D1: "1day" };
const ENTRY_CANDLES = 1_500;
const DAILY_CANDLES = 1_000;

export type RunnerDeps = {
  loadCandles: (symbol: string, timeframe: MarketTimeframe, limit: number) => Promise<DslCandle[]>;
  getQuote: (instrument: Instrument) => Promise<ProviderQuote>;
  getRates: (symbols: string[]) => Promise<Record<string, number>>;
  /** Tells the user about a signal or a closed trade (in-app, and email if they opted in). */
  notify: (userId: string, input: NotifyInput) => Promise<void>;
  /** Real orders for broker-mode deployments. */
  execution: {
    onSignal: (signal: SignalForExecution) => Promise<SignalOutcome>;
    close: (intentId: string, reason: string) => Promise<{ ok: boolean }>;
  };
};

export function databaseRunnerDeps(db: Db): RunnerDeps {
  return {
    async loadCandles(symbol, timeframe, limit) {
      const result = await db.query<{ candle_time: Date; open: string; high: string; low: string; close: string }>(
        `SELECT candle_time, open::text, high::text, low::text, close::text
           FROM market_candles
          WHERE symbol = $1 AND timeframe = $2 AND source = $3
          ORDER BY candle_time DESC LIMIT $4`,
        [symbol, timeframe, candleSource(symbol), Math.min(limit, marketCandleRetentionLimits[timeframe])],
      );
      return result.rows.reverse().map((row) => ({
        time: row.candle_time.toISOString(),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
      }));
    },
    getQuote: fetchProviderQuote,
    getRates: (symbols) => latestConversionRates(symbols, db),
    notify: (userId, input) => notify(userId, input, db),
    execution: {
      onSignal: (signal) => handleBrokerSignal(db, signal),
      close: (intentId, reason) => closeIntent(db, intentId, reason),
    },
  };
}

type ActiveDeployment = {
  id: string;
  status: "active" | "paused" | "stopped";
  user_id: string;
  version_id: string;
  name: string;
  instruments: string[];
  mode: "signals" | "paper" | "broker";
  broker_connection_id: string | null;
  paper_starting_balance: string;
  definition: unknown;
  definition_hash: string;
  /** Set when the strategy runs a prop-firm challenge (Challenge Guard). */
  prop_challenge: unknown;
};

type OpenPaperTrade = {
  id: string;
  side: "Long" | "Short";
  size_lots: string;
  entry_price: string;
  stop_price: string;
  target_price: string | null;
  opened_at: Date;
  last_candle_time: Date | null;
  commission_usd: string;
  version_id: string | null;
};

export type RunSummary = {
  deployments: number;
  evaluated: number;
  signals: number;
  tradesOpened: number;
  tradesClosed: number;
  skipped: Array<{ deploymentId: string; symbol: string; reason: string }>;
  errors: Array<{ deploymentId: string; symbol: string; error: string }>;
};

/** One compile and one indicator pass per distinct rule set and market. */
class PreparedCache {
  private compiled = new Map<string, CompiledStrategy>();
  private prepared = new Map<string, PreparedStrategy>();
  private candles = new Map<string, Promise<DslCandle[]>>();

  constructor(private deps: RunnerDeps) {}

  private load(symbol: string, timeframe: MarketTimeframe, limit: number) {
    // Keyed by the limit too: a daily strategy's entry candles and another
    // strategy's daily trend candles are the same timeframe, different lengths.
    const key = `${symbol}|${timeframe}|${limit}`;
    if (!this.candles.has(key)) this.candles.set(key, this.deps.loadCandles(symbol, timeframe, limit));
    return this.candles.get(key)!;
  }

  compile(hash: string, definition: unknown) {
    if (!this.compiled.has(hash)) this.compiled.set(hash, compileStrategy(definition));
    return this.compiled.get(hash)!;
  }

  /**
   * Why a strategy that reads daily or weekly series must not trade on this market now, or null. The daily
   * candles are the trend filter; if the newest is older than a long weekend plus a holiday allows, the filter
   * is describing a market that has moved on (UK100 daily candles once sat at 30 Nov for weeks).
   */
  async staleDailyReason(hash: string, definition: unknown, instrument: Instrument, nowMs: number) {
    const compiled = this.compile(hash, definition);
    if (!usesDailySeries(definition, compiled.entryTimeframe)) return null;
    const daily = await this.load(instrument.symbol, "1day", DAILY_CANDLES);
    const last = daily.length ? Date.parse(daily[daily.length - 1].time) : Number.NaN;
    if (!Number.isFinite(last)) return `No daily prices are stored for ${instrument.symbol}, so its daily trend is unknown.`;
    const ageDays = (nowMs - last) / 86_400_000;
    return ageDays > STALE_DAILY_DAYS
      ? `The daily prices for ${instrument.symbol} stop on ${new Date(last).toISOString().slice(0, 10)}, so its daily trend is out of date; nothing was done.`
      : null;
  }

  async prepare(hash: string, definition: unknown, instrument: Instrument) {
    const key = `${hash}|${instrument.symbol}`;
    if (!this.prepared.has(key)) {
      const compiled = this.compile(hash, definition);
      const [entryCandles, dailyCandles] = await Promise.all([
        this.load(instrument.symbol, STORED_TIMEFRAME[compiled.entryTimeframe], ENTRY_CANDLES),
        this.load(instrument.symbol, "1day", DAILY_CANDLES),
      ]);
      this.prepared.set(key, compiled.prepare({ entryCandles, dailyCandles, pipSize: instrument.pipSize }));
    }
    return this.prepared.get(key)!;
  }
}

/** A daily candle is stored with its opening time, so Friday\'s is 4 days old by Monday night; allow a holiday on top. */
export const STALE_DAILY_DAYS = 5;

/** Whether the rules read daily or weekly candles (an entry on the daily chart, or a daily/weekly indicator). */
export function usesDailySeries(definition: unknown, entryTimeframe: string) {
  if (entryTimeframe === "D1" || entryTimeframe === "W1") return true;
  const series = (definition as { series?: Record<string, { timeframe?: string }> } | null)?.series ?? {};
  return Object.values(series).some((item) => item?.timeframe === "D1" || item?.timeframe === "W1");
}

const formatPrice = (instrument: Instrument, value: number | null) =>
  value === null ? "None" : value.toLocaleString("en-US", { minimumFractionDigits: instrument.priceDecimals, maximumFractionDigits: instrument.priceDecimals });
const signedUsd = (value: number) => `${value >= 0 ? "+" : "−"}$${Math.abs(value).toFixed(2)}`;

/** Notifications must never break a run; a failure is logged and the run continues. */
async function safeNotify(deps: RunnerDeps, userId: string, input: NotifyInput) {
  try {
    await deps.notify(userId, input);
  } catch (error) {
    console.warn("A strategy notification could not be delivered.", error);
  }
}

/**
 * The candle a trade was filled in: the first one still open at the fill time
 * (it closes after it). candles.length when that candle is not stored yet.
 */
const fillCandleIndex = (candles: DslCandle[], filledAtMs: number, entryMs: number) => {
  const index = candles.findIndex((candle) => Date.parse(candle.time) + entryMs > filledAtMs);
  return index === -1 ? candles.length : index;
};

const indexAtOrBefore = (candles: DslCandle[], timeMs: number) => {
  for (let index = candles.length - 1; index >= 0; index -= 1) {
    if (Date.parse(candles[index].time) <= timeMs) return index;
  }
  return -1;
};

async function paperBalance(db: Db, deployment: ActiveDeployment) {
  const result = await db.query<{ net: string | null }>(
    "SELECT SUM(pnl_usd)::text AS net FROM paper_trades WHERE deployment_id = $1 AND status = 'CLOSED'",
    [deployment.id],
  );
  return Number(deployment.paper_starting_balance) + Number(result.rows[0]?.net ?? 0);
}

async function lossesToday(db: Db, deploymentId: string, symbol: string, now: Date) {
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM paper_trades
      WHERE deployment_id = $1 AND symbol = $2 AND status = 'CLOSED' AND pnl_usd < 0
        AND closed_at >= date_trunc('day', $3::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [deploymentId, symbol, now],
  );
  return Number(result.rows[0]?.count ?? 0);
}

/** Step 1: walk this deployment's open trades on a market through new candles. */
async function manageOpenTrades(
  db: Db,
  deps: RunnerDeps,
  context: { deployment: ActiveDeployment; instrument: Instrument; prepared: PreparedStrategy; entryMs: number; toIndex: number; rates: Record<string, number> },
  summary: RunSummary,
) {
  const { deployment, instrument, prepared, entryMs, toIndex, rates } = context;
  const open = await db.query<OpenPaperTrade>(
    `SELECT id, side, size_lots::text, entry_price::text, stop_price::text, target_price::text,
            opened_at, last_candle_time, commission_usd::text, version_id
       FROM paper_trades
      WHERE deployment_id = $1 AND symbol = $2 AND status = 'OPEN'
      FOR UPDATE`,
    [deployment.id, instrument.symbol],
  );

  // Always checked: a deployment switched away from broker mode may still have open orders.
  await manageBrokerOrders(db, deps, context, summary);

  for (const row of open.rows) {
    const trade = {
      direction: row.side === "Long" ? ("BUY" as const) : ("SELL" as const),
      stopLoss: Number(row.stop_price),
      takeProfit: row.target_price === null ? null : Number(row.target_price),
      entry: Number(row.entry_price),
      lots: Number(row.size_lots),
      commissionUsd: Number(row.commission_usd),
      openedAtMs: row.opened_at.getTime(),
    };
    const candles = prepared.entryCandles;
    const entryIndex = fillCandleIndex(candles, trade.openedAtMs, entryMs);
    // last_candle_time is the newest candle already applied to this trade.
    const fromIndex = row.last_candle_time ? indexAtOrBefore(candles, row.last_candle_time.getTime()) : entryIndex - 1;
    const walked = walkOpenTrade({ trade, prepared, instrument, entryMs, entryIndex, fromIndex, toIndex });

    if (walked.closed) {
      const { pnl, financing } = paperTradePnl({ instrument, trade, price: walked.closed.price, untilMs: walked.closed.closedAtMs, rates });
      await db.query(
        `UPDATE paper_trades
            SET status = 'CLOSED', close_price = $2, current_price = $2, pnl_usd = $3, financing_usd = $4,
                exit_reason = $5, closed_at = $6, last_candle_time = $7
          WHERE id = $1 AND status = 'OPEN'`,
        [row.id, walked.closed.price, pnl, financing, walked.closed.reason, new Date(walked.closed.closedAtMs), walked.closed.time],
      );
      summary.tradesClosed += 1;
      const risk = Math.abs(trade.entry - trade.stopLoss);
      const rMultiple = risk > 0 ? ((walked.closed.price - trade.entry) * (trade.direction === "BUY" ? 1 : -1)) / risk : 0;
      await safeNotify(deps, deployment.user_id, {
        category: "trade_alerts",
        title: `${instrument.symbol} closed by ${walked.closed.reason.toLowerCase()}: ${signedUsd(pnl)}`,
        body: `${deployment.name} · paper trade`,
        link: "/strategies",
        dedupeKey: `trade-closed:${row.id}`,
        email: {
          template: "position-closed",
          variables: {
            instrument: instrument.symbol,
            pnl: signedUsd(pnl),
            isProfit: pnl > 0,
            isLoss: pnl < 0,
            rMultiple: `${rMultiple >= 0 ? "+" : "−"}${Math.abs(rMultiple).toFixed(2)}R`,
            exitReason: walked.closed.reason.toLowerCase(),
            strategyName: deployment.name,
            account: "Paper",
            tradeUrl: "/strategies",
          },
        },
      });
    } else if (walked.mark !== null && walked.lastIndex > fromIndex) {
      const markedAtMs = Date.parse(candles[walked.lastIndex].time) + entryMs;
      const { pnl, financing } = paperTradePnl({ instrument, trade, price: walked.mark, untilMs: markedAtMs, rates });
      await db.query(
        "UPDATE paper_trades SET current_price = $2, pnl_usd = $3, financing_usd = $4, last_candle_time = $5 WHERE id = $1 AND status = 'OPEN'",
        [row.id, walked.mark, pnl, financing, candles[walked.lastIndex].time],
      );
    }
  }
}

/**
 * Open broker orders. The broker holds the stop and target, so those are left
 * to it (the reconcile job records them). The runner closes positions for the
 * exits only the strategy knows: rule exits, time stops and weekend closes.
 */
async function manageBrokerOrders(
  db: Db,
  deps: RunnerDeps,
  context: { deployment: ActiveDeployment; instrument: Instrument; prepared: PreparedStrategy; entryMs: number; toIndex: number },
  summary: RunSummary,
) {
  const { deployment, instrument, prepared, entryMs, toIndex } = context;
  const orders = await db.query<{ id: string; direction: "BUY" | "SELL"; stop_loss: string; take_profit: string | null; filled_at: Date | null; last_candle_time: Date | null }>(
    `SELECT id, direction, stop_loss::text, take_profit::text, filled_at, last_candle_time
       FROM order_intents WHERE deployment_id = $1 AND symbol = $2 AND state = 'open'`,
    [deployment.id, instrument.symbol],
  );
  for (const order of orders.rows) {
    if (!order.filled_at) continue;
    const candles = prepared.entryCandles;
    const entryIndex = fillCandleIndex(candles, order.filled_at.getTime(), entryMs);
    const fromIndex = order.last_candle_time ? indexAtOrBefore(candles, order.last_candle_time.getTime()) : entryIndex - 1;
    const walked = walkOpenTrade({
      trade: { direction: order.direction, stopLoss: Number(order.stop_loss), takeProfit: order.take_profit === null ? null : Number(order.take_profit) },
      prepared, instrument, entryMs, entryIndex, fromIndex, toIndex,
    });
    const reached = walked.closed ?? null;
    const lastIndex = reached ? reached.index : walked.lastIndex;
    if (reached && ["Rule exit", "Time stop", "Weekend close"].includes(reached.reason)) {
      const closed = await deps.execution.close(order.id, reached.reason);
      if (closed.ok) summary.tradesClosed += 1;
      else continue; // Try again next run.
    }
    if (lastIndex > fromIndex && candles[lastIndex]) {
      await db.query("UPDATE order_intents SET last_candle_time = $2 WHERE id = $1 AND state = 'open'", [order.id, candles[lastIndex].time]);
    }
  }
}

/**
 * What the newest closed candle showed for this market (a setup, or why not,
 * with each entry rule and whether it held), for Technical Signals. Replaces
 * the previous check for the market.
 */
async function recordMarketCheck(db: Db, deploymentId: string, symbol: string, prepared: PreparedStrategy, index: number, now: Date) {
  const explained = prepared.explain(index);
  const signal = explained.signal;
  await db.query(
    `INSERT INTO strategy_market_checks
       (deployment_id, symbol, checked_at, candle_time, direction, entry_price, stop_price, target_price, blocked_by, rules)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     ON CONFLICT (deployment_id, symbol) DO UPDATE SET
       checked_at = EXCLUDED.checked_at, candle_time = EXCLUDED.candle_time, direction = EXCLUDED.direction,
       entry_price = EXCLUDED.entry_price, stop_price = EXCLUDED.stop_price, target_price = EXCLUDED.target_price,
       blocked_by = EXCLUDED.blocked_by, rules = EXCLUDED.rules`,
    [
      deploymentId,
      symbol,
      now,
      prepared.entryCandles[index]?.time ?? null,
      signal?.direction ?? null,
      signal?.entryReference ?? null,
      signal?.stopLoss ?? null,
      signal?.takeProfit ?? null,
      explained.blockedBy,
      JSON.stringify({ long: explained.long, short: explained.short }),
    ],
  );
}

/** Step 2: a new entry on the newest closed candle. */
async function handleEntry(
  db: Db,
  deps: RunnerDeps,
  context: { deployment: ActiveDeployment; instrument: Instrument; prepared: PreparedStrategy; compiled: CompiledStrategy; now: Date; rates: Record<string, number>; dataIssue?: string | null },
  summary: RunSummary,
) {
  const { deployment, instrument, prepared, compiled, now, rates, dataIssue } = context;
  const latest = evaluateLatestSignal({ prepared, entryMs: compiled.entryMs, nowMs: now.getTime() });
  if (!latest.signal) return;
  const signal = latest.signal;

  let status: "NEW" | "FILLED" | "SKIPPED" = deployment.mode === "signals" ? "NEW" : "FILLED";
  let reason: string | null = null;
  if (!latest.fresh) {
    status = "SKIPPED";
    reason = "The signal candle closed more than one candle ago; nothing was done on old data.";
  } else if (dataIssue) {
    // The rules read a daily trend whose prices have stopped updating: record the signal, trade nothing.
    status = "SKIPPED";
    reason = dataIssue;
  }

  const inserted = await db.query<{ id: string }>(
    `INSERT INTO strategy_signals
       (deployment_id, user_id, version_id, symbol, direction, entry_timeframe, signal_time,
        entry_reference, stop_loss, take_profit, risk_reward, status, status_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (deployment_id, symbol, signal_time) DO NOTHING
     RETURNING id`,
    [
      deployment.id, deployment.user_id, deployment.version_id, instrument.symbol, signal.direction,
      compiled.entryTimeframe, signal.signalTime, signal.entryReference, signal.stopLoss, signal.takeProfit,
      signal.riskReward, status === "FILLED" ? "NEW" : status, reason,
    ],
  );
  const signalId = inserted.rows[0]?.id;
  if (!signalId) return; // Already handled by an earlier run.
  summary.signals += 1;
  const announce = (outcome: string) =>
    safeNotify(deps, deployment.user_id, {
      category: "trade_alerts",
      title: `${deployment.name}: ${signal.direction === "BUY" ? "Buy" : "Sell"} ${instrument.symbol}`,
      body: outcome,
      link: "/ai-signals",
      dedupeKey: `signal:${signalId}`,
      email: {
        template: "signal-alert",
        variables: {
          strategyName: deployment.name,
          side: signal.direction === "BUY" ? "Buy" : "Sell",
          isBuy: signal.direction === "BUY",
          instrument: instrument.symbol,
          timeframe: compiled.entryTimeframe,
          candleTime: new Date(Date.parse(signal.signalTime) + compiled.entryMs).toISOString().slice(11, 16) + " UTC",
          entry: formatPrice(instrument, signal.entryReference),
          stopLoss: formatPrice(instrument, signal.stopLoss),
          takeProfit: formatPrice(instrument, signal.takeProfit),
          rewardRisk: signal.riskReward === null ? "–" : signal.riskReward.toFixed(2),
          outcome,
          signalUrl: "/ai-signals",
        },
      },
    });

  if (status !== "FILLED") {
    if (status === "SKIPPED") summary.skipped.push({ deploymentId: deployment.id, symbol: instrument.symbol, reason: reason! });
    else await announce("Signals only: no trade was placed.");
    return;
  }

  // Challenge Guard: keep a prop-firm challenge inside the firm's limits.
  const guarded = await applyChallengeGuard(db, deployment, now, deps.notify);
  if (guarded) {
    await db.query("UPDATE strategy_signals SET status = 'SKIPPED', status_reason = $2 WHERE id = $1", [signalId, guarded.slice(0, 300)]);
    summary.skipped.push({ deploymentId: deployment.id, symbol: instrument.symbol, reason: guarded });
    return;
  }

  if (deployment.mode === "broker") {
    // The execution service decides, notifies (approval or fill) and records the order.
    const outcome = await deps.execution.onSignal({
      signalId,
      deploymentId: deployment.id,
      deploymentName: deployment.name,
      userId: deployment.user_id,
      versionId: deployment.version_id,
      connectionId: deployment.broker_connection_id ?? "",
      instrument,
      direction: signal.direction,
      stopLoss: signal.stopLoss,
      takeProfit: signal.takeProfit,
      strategyRiskPercent: prepared.riskPercent,
      minRewardRisk: compiled.definition.filters?.minRewardRisk,
      expiresAt: new Date(Date.parse(signal.signalTime) + 2 * compiled.entryMs),
    });
    await db.query("UPDATE strategy_signals SET status = $2, status_reason = $3 WHERE id = $1", [signalId, outcome.status, outcome.reason]);
    if (outcome.status === "SKIPPED") summary.skipped.push({ deploymentId: deployment.id, symbol: instrument.symbol, reason: outcome.reason });
    else if (outcome.status === "FILLED") summary.tradesOpened += 1;
    return;
  }

  const skip = async (why: string) => {
    await db.query("UPDATE strategy_signals SET status = 'SKIPPED', status_reason = $2 WHERE id = $1", [signalId, why]);
    summary.skipped.push({ deploymentId: deployment.id, symbol: instrument.symbol, reason: why });
  };

  const open = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM paper_trades WHERE deployment_id = $1 AND symbol = $2 AND status = 'OPEN'",
    [deployment.id, instrument.symbol],
  );
  if (Number(open.rows[0]?.count ?? 0) > 0) return skip("A trade on this market is already open (one at a time, as in the backtest).");
  if (prepared.maxDailyLosses !== null && (await lossesToday(db, deployment.id, instrument.symbol, now)) >= prepared.maxDailyLosses) {
    return skip(`The strategy's daily loss limit (${prepared.maxDailyLosses}) has been reached.`);
  }
  if (!isMarketOpen(instrument, now)) return skip("The market is closed.");

  let quote: ProviderQuote;
  try {
    quote = await deps.getQuote(instrument);
  } catch (error) {
    return skip(`No live price: ${error instanceof Error ? error.message : "unavailable"}.`);
  }
  if (!isCurrentQuoteFresh(quote.quoteTimestamp, now.getTime())) return skip("The live price is out of date.");

  const plan = planPaperEntry({
    instrument,
    signal,
    quote,
    balance: await paperBalance(db, deployment),
    riskPercent: prepared.riskPercent,
    minRewardRisk: compiled.definition.filters?.minRewardRisk,
    rates,
  });
  if (!plan.ok) return skip(plan.reason);

  const trade = await db.query<{ id: string }>(
    `INSERT INTO paper_trades
       (session_id, symbol, side, size_lots, entry_price, stop_price, target_price, current_price,
        opened_at, last_candle_time, journal, deployment_id, signal_id, version_id, commission_usd, risk_usd, pnl_usd)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $5, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING id`,
    [
      deployment.user_id, instrument.symbol, plan.side, plan.lots, plan.entry, signal.stopLoss, signal.takeProfit,
      now, signal.signalTime,
      `Opened by "${deployment.name}" on the ${signal.signalTime} ${compiled.entryTimeframe} candle. ` +
        `Filled at mid ${plan.mid} plus ${plan.costPoints.toFixed(2)} points of spread and slippage.`,
      deployment.id, signalId, deployment.version_id, plan.commissionUsd, plan.riskUsd, -plan.commissionUsd,
    ],
  );
  await db.query("UPDATE strategy_signals SET status = 'FILLED', paper_trade_id = $2 WHERE id = $1", [signalId, trade.rows[0].id]);
  summary.tradesOpened += 1;
  await announce(`A paper trade of ${plan.lots} lots was opened at ${formatPrice(instrument, plan.entry)}.`);
}

export async function runDeployments({ db, now = new Date(), deps = databaseRunnerDeps(db) }: { db: Db; now?: Date; deps?: RunnerDeps }): Promise<RunSummary> {
  const deployments = await db.query<ActiveDeployment>(
    // Paused and stopped deployments are included while they still have open
    // paper trades: those keep being managed to their exits, but nothing new opens.
    `SELECT d.id, d.status, d.user_id, d.version_id, d.name, d.instruments, d.mode, d.broker_connection_id, d.paper_starting_balance::text,
            v.definition, v.definition_hash, d.prop_challenge
       FROM strategy_deployments AS d
       JOIN tester_strategy_versions AS v ON v.id = d.version_id
      WHERE d.status = 'active'
         OR EXISTS (SELECT 1 FROM paper_trades AS t WHERE t.deployment_id = d.id AND t.status = 'OPEN')
         OR EXISTS (SELECT 1 FROM order_intents AS o WHERE o.deployment_id = d.id AND o.state = 'open')
      ORDER BY d.activated_at`,
  );
  const summary: RunSummary = { deployments: deployments.rows.length, evaluated: 0, signals: 0, tradesOpened: 0, tradesClosed: 0, skipped: [], errors: [] };
  if (deployments.rows.length === 0) return summary;

  const cache = new PreparedCache(deps);
  const rates = await deps.getRates([...new Set(deployments.rows.flatMap((row) => row.instruments))]);

  for (const deployment of deployments.rows) {
    for (const symbol of deployment.instruments) {
      const instrument = getInstrument(symbol);
      if (!instrument) {
        summary.errors.push({ deploymentId: deployment.id, symbol, error: "Unknown market." });
        continue;
      }
      try {
        const compiled = cache.compile(deployment.definition_hash, deployment.definition);
        const prepared = await cache.prepare(deployment.definition_hash, deployment.definition, instrument);
        const latest = evaluateLatestSignal({ prepared, entryMs: compiled.entryMs, nowMs: now.getTime() });
        if (latest.index < 0) continue;
        summary.evaluated += 1;
        await manageOpenTrades(db, deps, { deployment, instrument, prepared, entryMs: compiled.entryMs, toIndex: latest.index, rates }, summary);
        if (deployment.status === "active") {
          await recordMarketCheck(db, deployment.id, instrument.symbol, prepared, latest.index, now);
          const dataIssue = await cache.staleDailyReason(deployment.definition_hash, deployment.definition, instrument, now.getTime());
          await handleEntry(db, deps, { deployment, instrument, prepared, compiled, now, rates, dataIssue }, summary);
        }
      } catch (error) {
        summary.errors.push({ deploymentId: deployment.id, symbol, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (deployment.status === "active") {
      await db.query("UPDATE strategy_deployments SET last_run_at = $2 WHERE id = $1", [deployment.id, now]);
    }
  }
  return summary;
}
