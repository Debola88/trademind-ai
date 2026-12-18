import type { PoolClient } from "pg";
import { candleSource, getPool } from "./market-data-store";
import { latestConversionRates } from "./market-data/conversion";
import { calculatePaperTradePnl } from "@trademind/shared/paper-trade-math";
import {
  getSignalPlanExpiresAt,
  isCurrentQuoteFresh,
} from "@trademind/shared/trade-plan-window";
import { fetchTiingoFxQuote } from "./tiingo-market-data.mjs";
import {
  buildTrendPullbackSignal,
  TREND_PULLBACK_STRATEGY_VERSION,
} from "@trademind/shared/strategy/trend-pullback";
import {
  recordSignalLog,
  resolvePendingSignalLogs,
} from "./signal-log-store";

export const FORWARD_TEST_SESSION_ID = "00000000-0000-0000-0000-000000000001";

export type PaperTradeRow = {
  id: string;
  symbol: string;
  side: "Long" | "Short";
  size_lots: string;
  entry_price: string;
  stop_price: string;
  /** Null for strategy trades without a fixed target. */
  target_price: string | null;
  current_price: string;
  status: "OPEN" | "CLOSED";
  opened_at: Date;
  closed_at: Date | null;
  close_price: string | null;
  pnl_usd: string;
  journal: string;
  last_candle_time: Date | null;
};

function calculatePnl(
  row: Pick<PaperTradeRow, "symbol" | "side" | "size_lots" | "entry_price">,
  price: number,
  rates: Record<string, number> = {},
) {
  return calculatePaperTradePnl({
    symbol: row.symbol,
    side: row.side,
    sizeLots: Number(row.size_lots),
    entry: Number(row.entry_price),
    price,
    rates,
  });
}

/**
 * Settles open manual and forward-test trades at their stop or target.
 * Trades opened by a strategy deployment are skipped: the strategy runner
 * manages those, including rule exits, time stops and weekend closes.
 */
async function progressOpenTrades(
  client: PoolClient,
  sessionId?: string,
): Promise<number> {
  const query = sessionId
    ? `SELECT id, symbol, side, size_lots::text, entry_price::text,
            stop_price::text, target_price::text, current_price::text,
            status, opened_at, closed_at, close_price::text,
            pnl_usd::text, journal, last_candle_time
     FROM paper_trades
     WHERE session_id = $1 AND status = 'OPEN' AND deployment_id IS NULL
     FOR UPDATE`
    : `SELECT id, symbol, side, size_lots::text, entry_price::text,
            stop_price::text, target_price::text, current_price::text,
            status, opened_at, closed_at, close_price::text,
            pnl_usd::text, journal, last_candle_time
     FROM paper_trades
     WHERE status = 'OPEN' AND deployment_id IS NULL
     FOR UPDATE`;

  const openTrades = await client.query<PaperTradeRow>(
    query,
    sessionId ? [sessionId] : [],
  );

  let settledCount = 0;
  const rates = await latestConversionRates([...new Set(openTrades.rows.map((trade) => trade.symbol))], client);

  for (const trade of openTrades.rows) {
    const candles = await client.query<{
      candle_time: Date;
      open: string;
      high: string;
      low: string;
      close: string;
    }>(
      `SELECT candle_time, open::text, high::text, low::text, close::text
       FROM market_candles
       WHERE symbol = $1 AND timeframe = '1h'
         AND source = $4
         AND candle_time > COALESCE($2::timestamptz, $3::timestamptz)
         AND candle_time + interval '1 hour' <= now()
       ORDER BY candle_time ASC`,
      [trade.symbol, trade.last_candle_time, trade.opened_at, candleSource(trade.symbol)],
    );

    let currentPrice = Number(trade.current_price);
    let closePrice: number | null = null;
    let lastCandleTime: Date | null = null;
    const stop = Number(trade.stop_price);
    const target = Number(trade.target_price);

    for (const candle of candles.rows) {
      const open = Number(candle.open);
      const high = Number(candle.high);
      const low = Number(candle.low);
      const stopTouched = trade.side === "Long" ? low <= stop : high >= stop;
      const targetTouched =
        trade.side === "Long" ? high >= target : low <= target;
      lastCandleTime = candle.candle_time;

      if (stopTouched) {
        closePrice =
          trade.side === "Long" ? Math.min(open, stop) : Math.max(open, stop);
        break;
      }
      if (targetTouched) {
        closePrice =
          trade.side === "Long"
            ? Math.max(open, target)
            : Math.min(open, target);
        break;
      }
      currentPrice = Number(candle.close);
    }

    if (closePrice !== null) {
      settledCount += 1;

      await client.query(
        `UPDATE paper_trades
   SET current_price = $1, close_price = $1, pnl_usd = $2,
       status = 'CLOSED',
       closed_at = $3::timestamptz + interval '1 hour',
       last_candle_time = $3
   WHERE id = $4`,
        [closePrice, calculatePnl(trade, closePrice, rates), lastCandleTime, trade.id],
      );
    } else if (lastCandleTime) {
      await client.query(
        `UPDATE paper_trades
         SET current_price = $1, pnl_usd = $2, last_candle_time = $3
         WHERE id = $4`,
        [
          currentPrice,
          calculatePnl(trade, currentPrice, rates),
          lastCandleTime,
          trade.id,
        ],
      );
    }
  }

  return settledCount;
}

export async function listPaperTrades(
  sessionId: string,
  options: { includeForwardTest?: boolean } = {},
) {
  const { includeForwardTest = true } = options;
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await progressOpenTrades(client, sessionId);
    if (includeForwardTest && sessionId !== FORWARD_TEST_SESSION_ID) {
      await progressOpenTrades(client, FORWARD_TEST_SESSION_ID);
    }
    const query =
      includeForwardTest && sessionId !== FORWARD_TEST_SESSION_ID
        ? `SELECT id, symbol, side, size_lots::text, entry_price::text,
                  stop_price::text, target_price::text, current_price::text,
                  status, opened_at, closed_at, close_price::text,
                  pnl_usd::text, journal, last_candle_time
           FROM paper_trades
           WHERE session_id = $1 OR session_id = '00000000-0000-0000-0000-000000000001'
           ORDER BY opened_at DESC`
        : `SELECT id, symbol, side, size_lots::text, entry_price::text,
                  stop_price::text, target_price::text, current_price::text,
                  status, opened_at, closed_at, close_price::text,
                  pnl_usd::text, journal, last_candle_time
           FROM paper_trades
           WHERE session_id = $1
           ORDER BY opened_at DESC`;
    const result = await client.query<PaperTradeRow>(query, [sessionId]);
    await client.query("COMMIT");
    return result.rows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createPaperTrade(
  sessionId: string,
  trade: {
    symbol: string;
    side: "Long" | "Short";
    sizeLots: number;
    entry: number;
    stop: number;
    target: number;
    journal?: string;
  },
) {
  const result = await getPool().query(
    `INSERT INTO paper_trades
      (session_id, symbol, side, size_lots, entry_price, stop_price,
       target_price, current_price, last_candle_time, journal)
     SELECT $1, $2, $3, $4, $5, $6, $7, $5,
            (SELECT MAX(candle_time) FROM market_candles
             WHERE symbol = $2 AND timeframe = '1h' AND source = $9),
            $8
     WHERE EXISTS (
       SELECT 1 FROM market_candles
       WHERE symbol = $2 AND timeframe = '1h' AND source = $9
     )
     RETURNING id`,
    [
      sessionId,
      trade.symbol,
      trade.side,
      trade.sizeLots,
      trade.entry,
      trade.stop,
      trade.target,
      trade.journal ?? "",
      candleSource(trade.symbol),
    ],
  );
  if (result.rowCount === 0) {
    throw new Error(
      `No stored hourly candle data is available for ${trade.symbol}.`,
    );
  }
}

export async function closePaperTrade(sessionId: string, id: string) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const initiallyOpen = await client.query(
      `SELECT id FROM paper_trades
      WHERE id = $1 AND session_id = $2 AND status = 'OPEN'
       FOR UPDATE`,
      [id, sessionId],
    );
    if (initiallyOpen.rowCount !== 1) {
      await client.query("ROLLBACK");
      return false;
    }
    await progressOpenTrades(client, sessionId);
    const current = await client.query<{
      symbol: string;
      side: "Long" | "Short";
      size_lots: string;
      entry_price: string;
      current_price: string;
      status: "OPEN" | "CLOSED";
    }>(
      `SELECT symbol, side, size_lots::text, entry_price::text,
              current_price::text, status
       FROM paper_trades
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    if (current.rowCount !== 1) {
      await client.query("ROLLBACK");
      return false;
    }
    const trade = current.rows[0];
    if (trade.status === "OPEN") {
      const closePrice = Number(trade.current_price);
      const pnl = calculatePaperTradePnl({
        symbol: trade.symbol,
        side: trade.side,
        sizeLots: Number(trade.size_lots),
        entry: Number(trade.entry_price),
        price: closePrice,
        rates: await latestConversionRates([trade.symbol], client),
      });
      await client.query(
        `UPDATE paper_trades
         SET status = 'CLOSED', closed_at = now(), close_price = $1,
             pnl_usd = $2, exit_reason = 'Closed by you'
         WHERE id = $3 AND status = 'OPEN'`,
        [closePrice, pnl, id],
      );
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updatePaperTradeJournal(
  sessionId: string,
  id: string,
  journal: string,
) {
  const result = await getPool().query(
    `UPDATE paper_trades SET journal = $1
     WHERE id = $2 AND session_id = $3
     RETURNING id`,
    [journal, id, sessionId],
  );
  return result.rowCount === 1;
}

type ForwardTestConfig = {
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
  maxSignalAgeMinutes: number;
};

function readNumberEnv(name: string, fallback: number, min: number) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) {
    throw new Error(`${name} must be a number of at least ${min}.`);
  }
  return value;
}

// Keep forward-test costs aligned with the Backtesting page defaults.
export function readForwardTestConfig(): ForwardTestConfig {
  return {
    spreadPips: readNumberEnv("FORWARD_TEST_SPREAD_PIPS", 0.4, 0),
    slippagePips: readNumberEnv("FORWARD_TEST_SLIPPAGE_PIPS", 0.2, 0),
    commissionPerLotPerSideUsd: readNumberEnv(
      "FORWARD_TEST_COMMISSION_USD_PER_LOT_PER_SIDE",
      3.5,
      0,
    ),
    maxSignalAgeMinutes: readNumberEnv(
      "FORWARD_TEST_MAX_SIGNAL_AGE_MINUTES",
      90,
      1,
    ),
  };
}

// Round-trip cost in pips, using the same formula as the backtest: spread, plus
// slippage on both sides, plus commission on both sides.
export function forwardTestCostPips(
  symbol: string,
  entry: number,
  config: Pick<
    ForwardTestConfig,
    "spreadPips" | "slippagePips" | "commissionPerLotPerSideUsd"
  >,
) {
  const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const pipValueUsdPerLot = symbol.endsWith("JPY")
    ? (100_000 * pip) / entry
    : 100_000 * pip;
  return (
    config.spreadPips +
    config.slippagePips * 2 +
    (config.commissionPerLotPerSideUsd * 2) / pipValueUsdPerLot
  );
}

const FORWARD_TEST_MIN_DAILY_CANDLES = 200;
const FORWARD_TEST_MIN_ENTRY_CANDLES = 60;
const FORWARD_TEST_CANDLE_WINDOW = 500;

function calculateWilderRsi(candles: Array<{ close: number }>) {
  const period = 14;
  const changes = candles
    .slice(1)
    .map((candle, index) => candle.close - candles[index].close);
  let averageGain =
    changes.slice(0, period).reduce((sum, change) => sum + Math.max(change, 0), 0) /
    period;
  let averageLoss =
    changes.slice(0, period).reduce((sum, change) => sum + Math.max(-change, 0), 0) /
    period;

  for (let index = period; index < changes.length; index += 1) {
    averageGain =
      (averageGain * (period - 1) + Math.max(changes[index], 0)) / period;
    averageLoss =
      (averageLoss * (period - 1) + Math.max(-changes[index], 0)) / period;
  }
  if (averageGain === 0 && averageLoss === 0) return 50;
  if (averageLoss === 0) return 100;
  if (averageGain === 0) return 0;
  return 100 - 100 / (1 + averageGain / averageLoss);
}

function scoreForwardSetup(
  direction: "BUY" | "SELL",
  candles: Array<{ close: number }>,
) {
  const rsi14 = calculateWilderRsi(candles);
  const momentumSupportsDirection =
    (direction === "BUY" && rsi14 >= 50 && rsi14 <= 70) ||
    (direction === "SELL" && rsi14 >= 30 && rsi14 <= 50);
  // This is a checklist, not a quality rating. A signal is only logged once the
  // trend, pullback, entry and risk checks have all passed, which is 95 of the
  // 100 points by definition; momentum is the only part that can vary. So every
  // logged signal is grade A, and the grade says nothing about how the trade
  // will turn out. Measured outcomes (the evidence report) are the only guide.
  const score = 95 + (momentumSupportsDirection ? 5 : 0);
  return {
    score,
    grade: score >= 85 ? "A" as const : score >= 70 ? "B" as const : "C" as const,
    rsi14,
  };
}

export type ForwardTestQuote = { bid: number; ask: number; quoteTimestamp: string };

export type ForwardTestFill =
  | {
      ok: true;
      side: "Long" | "Short";
      /** Mid price of the live quote the fill is based on. */
      marketPrice: number;
      /** Entry after the full round-trip cost is charged up front. */
      entry: number;
      spreadPips: number;
      costPips: number;
      lots: number;
    }
  | {
      ok: false;
      action:
        | "SKIPPED_NO_QUOTE"
        | "SKIPPED_PRICE_LEFT_ZONE"
        | "SKIPPED_LEVELS_INVALID"
        | "SKIPPED_COST_TOO_HIGH"
        | "SKIPPED_REWARD_TOO_SMALL";
    };

/**
 * Decides whether, and at what price, the forward test opens a paper trade for
 * a signal. It uses the live bid and ask at the moment the signal is seen, not
 * the signal candle's close: that close can be many minutes old by the time the
 * job runs, and nobody could trade at it. The spread charged is the real one
 * from the quote (it is far wider around the daily rollover than any average).
 *
 * The same rules a person following the plan must obey apply: the price must
 * still be inside the entry zone, and the reward must still be at least 1.5
 * times the risk after costs. Without a fresh quote no trade is opened.
 */
export function planForwardTestFill(input: {
  symbol: string;
  direction: "BUY" | "SELL";
  entryMin: number;
  entryMax: number;
  stop: number;
  target: number;
  quote: ForwardTestQuote | null;
  positionRiskUsd: number;
  config: Pick<ForwardTestConfig, "slippagePips" | "commissionPerLotPerSideUsd">;
  nowMs?: number;
}): ForwardTestFill {
  const { symbol, quote, stop, target } = input;
  if (
    !quote ||
    !Number.isFinite(quote.bid) ||
    !Number.isFinite(quote.ask) ||
    quote.bid <= 0 ||
    quote.ask < quote.bid ||
    !isCurrentQuoteFresh(quote.quoteTimestamp, input.nowMs ?? Date.now())
  ) {
    return { ok: false, action: "SKIPPED_NO_QUOTE" };
  }
  const side = input.direction === "BUY" ? "Long" : "Short";
  const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const marketPrice = (quote.bid + quote.ask) / 2;
  if (marketPrice < input.entryMin || marketPrice > input.entryMax) {
    return { ok: false, action: "SKIPPED_PRICE_LEFT_ZONE" };
  }
  // The stop and target must be on the correct sides of the live price itself,
  // before any cost is applied.
  const levelsValid =
    side === "Long"
      ? stop < marketPrice && target > marketPrice
      : stop > marketPrice && target < marketPrice;
  if (!levelsValid) {
    return { ok: false, action: "SKIPPED_LEVELS_INVALID" };
  }

  const spreadPips = (quote.ask - quote.bid) / pip;
  const costPips = forwardTestCostPips(symbol, marketPrice, {
    spreadPips,
    slippagePips: input.config.slippagePips,
    commissionPerLotPerSideUsd: input.config.commissionPerLotPerSideUsd,
  });
  // Costs are paid up front: the entry is moved against the trade by the full
  // round-trip cost, so profit and loss on the paper trade match the backtest,
  // which subtracts the same costs at the exit.
  const entry =
    side === "Long" ? marketPrice + costPips * pip : marketPrice - costPips * pip;
  if (
    (side === "Long" && (entry >= target || stop >= entry)) ||
    (side === "Short" && (entry <= target || stop <= entry))
  ) {
    return { ok: false, action: "SKIPPED_COST_TOO_HIGH" };
  }
  const riskPips = Math.abs(entry - stop) / pip;
  const rewardPips = Math.abs(target - entry) / pip;
  if (rewardPips / riskPips < 1.5) {
    return { ok: false, action: "SKIPPED_REWARD_TOO_SMALL" };
  }
  const pipValueUsdPerLot = symbol.endsWith("JPY")
    ? (100_000 * pip) / marketPrice
    : 100_000 * pip;
  const lots = Number(
    Math.max(0.01, input.positionRiskUsd / (riskPips * pipValueUsdPerLot)).toFixed(2),
  );
  return { ok: true, side, marketPrice, entry, spreadPips, costPips, lots };
}

async function fetchLiveQuote(symbol: string): Promise<ForwardTestQuote | null> {
  const apiKey = process.env.TIINGO_API_KEY;
  if (!apiKey) return null;
  try {
    return await fetchTiingoFxQuote({ apiKey, symbol });
  } catch (error) {
    console.warn(
      `No live ${symbol} quote for the forward test: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return null;
  }
}

export async function syncForwardTestTrades(options?: {
  accountBalanceUsd?: number;
  maxRiskPercent?: number;
  /** Supplies the live bid and ask for a pair (replaceable in tests). */
  getQuote?: (symbol: string) => Promise<ForwardTestQuote | null>;
}) {
  const accountBalanceUsd = options?.accountBalanceUsd ?? 10_000;
  const maxRiskPercent = options?.maxRiskPercent ?? 1;
  const positionRiskUsd = (accountBalanceUsd * maxRiskPercent) / 100;
  const config = readForwardTestConfig();
  const getQuote = options?.getQuote ?? fetchLiveQuote;

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // 1. Progress and settle all open paper trades across all sessions
    const settledCount = await progressOpenTrades(client);
    const resolvedSignalCount = await resolvePendingSignalLogs(client, {
      now: new Date(),
      costPips: (symbol, entry) => forwardTestCostPips(symbol, entry, config),
    });

    // 2. Scan pairs for active setups on completed D1 and entry candles
    const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"] as const;
    let newTradesCount = 0;
    const details: Array<{
      symbol: string;
      action:
        | "OPENED"
        | "SKIPPED_ALREADY_OPEN"
        | "SKIPPED_COST_TOO_HIGH"
        | "SKIPPED_NO_QUOTE"
        | "SKIPPED_PRICE_LEFT_ZONE"
        | "SKIPPED_LEVELS_INVALID"
        | "SKIPPED_REWARD_TOO_SMALL"
        | "NO_SIGNAL"
        | "INSUFFICIENT_DATA"
        | "STALE_DATA";
      direction?: string;
      tradeId?: string;
    }> = [];

    for (const symbol of pairs) {
      async function loadCompletedCandles(
        timeframe: "1day" | "4h" | "1h",
        duration: string,
      ) {
        const result = await client.query<{
          candle_time: Date;
          open: string;
          high: string;
          low: string;
          close: string;
        }>(
          `SELECT candle_time, open::text, high::text, low::text, close::text
           FROM market_candles
           WHERE symbol = $1 AND timeframe = $2
             AND source = $4
             AND candle_time + $3::interval <= now()
           ORDER BY candle_time DESC
           LIMIT ${FORWARD_TEST_CANDLE_WINDOW}`,
          [symbol, timeframe, duration, candleSource(symbol)],
        );
        return result.rows.reverse().map((candle) => ({
          time: candle.candle_time.toISOString(),
          open: Number(candle.open),
          high: Number(candle.high),
          low: Number(candle.low),
          close: Number(candle.close),
        }));
      }

      const [dailyCandles, h4Candles, h1Candles] = await Promise.all([
        loadCompletedCandles("1day", "1 day"),
        loadCompletedCandles("4h", "4 hours"),
        loadCompletedCandles("1h", "1 hour"),
      ]);
      if (
        dailyCandles.length < FORWARD_TEST_MIN_DAILY_CANDLES ||
        Math.max(h1Candles.length, h4Candles.length) <
          FORWARD_TEST_MIN_ENTRY_CANDLES
      ) {
        details.push({ symbol, action: "INSUFFICIENT_DATA" });
        continue;
      }

      const trendSignal = buildTrendPullbackSignal({
        symbol,
        dailyCandles,
        h4Candles,
        h1Candles,
        generatedAt: new Date().toISOString(),
        accountRiskPercent: maxRiskPercent,
      });
      if (
        (trendSignal.direction !== "BUY" &&
          trendSignal.direction !== "SELL") ||
        trendSignal.stopLoss == null ||
        trendSignal.takeProfit == null ||
        trendSignal.entryMin == null ||
        trendSignal.entryMax == null ||
        trendSignal.riskReward == null
      ) {
        details.push({ symbol, action: "NO_SIGNAL" });
        continue;
      }

      const entryCandles =
        trendSignal.entryTimeframe === "H4" ? h4Candles : h1Candles;
      const lastCandle = entryCandles.at(-1);
      if (!lastCandle) {
        details.push({ symbol, action: "INSUFFICIENT_DATA" });
        continue;
      }

      const signalTimeframe: "H1" | "H4" =
        trendSignal.entryTimeframe === "H4" ? "H4" : "H1";
      const signalKey =
        `${symbol}|${signalTimeframe}|${Date.parse(lastCandle.time)}`;
      // Never act on an old candle. If the data feed stalls, the newest stored
      // candle can be hours old, and its close is not a price anyone could
      // trade at now.
      const entryDurationMs =
        trendSignal.entryTimeframe === "H4" ? 4 * 3_600_000 : 3_600_000;
      const completedAt = Date.parse(lastCandle.time) + entryDurationMs;
      const ageMinutes = (Date.now() - completedAt) / 60_000;
      if (ageMinutes > config.maxSignalAgeMinutes) {
        details.push({ symbol, action: "STALE_DATA" });
        continue;
      }

      // Every fresh strategy signal is logged, whether or not a paper trade is
      // opened for it. Logging only the trades that pass the paper-trading
      // checks below would bias the track record.
      const setupScore = scoreForwardSetup(trendSignal.direction, entryCandles);
      await recordSignalLog(
        {
          signalKey,
          symbol,
          direction: trendSignal.direction,
          strategyName: "Trend Pullback",
          strategyVersion: TREND_PULLBACK_STRATEGY_VERSION,
          entryTimeframe: signalTimeframe,
          signalTime: lastCandle.time,
          expiresAt: getSignalPlanExpiresAt(lastCandle.time, signalTimeframe),
          entry: (trendSignal.entryMin + trendSignal.entryMax) / 2,
          entryMin: trendSignal.entryMin,
          entryMax: trendSignal.entryMax,
          stop: trendSignal.stopLoss,
          target: trendSignal.takeProfit,
          ruleScore: setupScore.score,
          ruleGrade: setupScore.grade,
          setup: {
            trend: trendSignal.trendDirection,
            pullbackConfirmed: trendSignal.pullbackConfirmed,
            entryConfirmation: "Confirmed",
            riskValidation: "Passed",
            rsi14: setupScore.rsi14,
            targetBasis: trendSignal.targetBasis ?? null,
            riskReward: trendSignal.riskReward,
            reason: trendSignal.reason,
            source: "hourly-forward-test",
          },
        },
        client,
      );

      const openCheck = await client.query(
        `SELECT id FROM paper_trades
         WHERE session_id = $1 AND symbol = $2 AND status = 'OPEN'`,
        [FORWARD_TEST_SESSION_ID, symbol],
      );
      if ((openCheck.rowCount ?? 0) > 0) {
        details.push({ symbol, action: "SKIPPED_ALREADY_OPEN" });
        continue;
      }

      const stop = trendSignal.stopLoss;
      const target = trendSignal.takeProfit;
      // Fill at the live bid/ask now, with the real spread, not at a candle
      // close that may be many minutes old.
      const fill = planForwardTestFill({
        symbol,
        direction: trendSignal.direction,
        entryMin: trendSignal.entryMin,
        entryMax: trendSignal.entryMax,
        stop,
        target,
        quote: await getQuote(symbol),
        positionRiskUsd,
        config,
      });
      if (!fill.ok) {
        details.push({ symbol, action: fill.action });
        continue;
      }
      const { side, marketPrice, entry, costPips, lots } = fill;

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO paper_trades
          (session_id, symbol, side, size_lots, entry_price, stop_price,
           target_price, current_price, last_candle_time, journal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          FORWARD_TEST_SESSION_ID,
          symbol,
          side,
          lots,
          entry,
          stop,
          target,
          marketPrice,
          new Date(lastCandle.time),
          `Automated Trend Pullback ${side} signal on the ${lastCandle.time} ${trendSignal.entryTimeframe} candle. Target basis: ${trendSignal.targetBasis ?? "Trend Pullback plan"}. Filled from the live quote at mid ${marketPrice}. Entry includes ${costPips.toFixed(2)} pips of costs (quoted spread ${fill.spreadPips.toFixed(2)}, slippage ${config.slippagePips} per side, commission $${config.commissionPerLotPerSideUsd} per lot per side).`,
        ],
      );

      newTradesCount += 1;
      details.push({
        symbol,
        action: "OPENED",
        direction: trendSignal.direction,
        tradeId: inserted.rows[0]?.id,
      });
    }

    const openCountRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text as count FROM paper_trades
       WHERE session_id = $1 AND status = 'OPEN'`,
      [FORWARD_TEST_SESSION_ID],
    );
    const totalCountRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text as count FROM paper_trades
       WHERE session_id = $1`,
      [FORWARD_TEST_SESSION_ID],
    );

    await client.query("COMMIT");

    return {
      settledTrades: settledCount,
      resolvedSignals: resolvedSignalCount,
      newTrades: newTradesCount,
      openTradesCount: Number(openCountRes.rows[0]?.count ?? 0),
      totalForwardTrades: Number(totalCountRes.rows[0]?.count ?? 0),
      details,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
