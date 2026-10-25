import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";
import { calculatePaperTradePnl } from "@trademind/shared/paper-trade-math";
import { evaluateLondonMomentumRules } from "@trademind/shared/london-momentum-rules";

export const FORWARD_TEST_SESSION_ID = "00000000-0000-0000-0000-000000000001";

export type PaperTradeRow = {
  id: string;
  symbol: string;
  side: "Long" | "Short";
  size_lots: string;
  entry_price: string;
  stop_price: string;
  target_price: string;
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
) {
  return calculatePaperTradePnl({
    symbol: row.symbol,
    side: row.side,
    sizeLots: Number(row.size_lots),
    entry: Number(row.entry_price),
    price,
  });
}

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
     WHERE session_id = $1 AND status = 'OPEN'
     FOR UPDATE`
    : `SELECT id, symbol, side, size_lots::text, entry_price::text,
            stop_price::text, target_price::text, current_price::text,
            status, opened_at, closed_at, close_price::text,
            pnl_usd::text, journal, last_candle_time
     FROM paper_trades
     WHERE status = 'OPEN'
     FOR UPDATE`;

  const openTrades = await client.query<PaperTradeRow>(
    query,
    sessionId ? [sessionId] : [],
  );

  let settledCount = 0;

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
         AND candle_time > COALESCE($2::timestamptz, $3::timestamptz)
         AND candle_time + interval '1 hour' <= now()
       ORDER BY candle_time ASC`,
      [trade.symbol, trade.last_candle_time, trade.opened_at],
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
        [closePrice, calculatePnl(trade, closePrice), lastCandleTime, trade.id],
      );
    } else if (lastCandleTime) {
      await client.query(
        `UPDATE paper_trades
         SET current_price = $1, pnl_usd = $2, last_candle_time = $3
         WHERE id = $4`,
        [
          currentPrice,
          calculatePnl(trade, currentPrice),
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
             WHERE symbol = $2 AND timeframe = '1h'),
            $8
     WHERE EXISTS (
       SELECT 1 FROM market_candles
       WHERE symbol = $2 AND timeframe = '1h'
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
      });
      await client.query(
        `UPDATE paper_trades
         SET status = 'CLOSED', closed_at = now(), close_price = $1,
             pnl_usd = $2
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
  enabledRules: boolean[];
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

// The forward test has to trade exactly the strategy that was backtested, with
// the same costs. The defaults match the Backtesting page defaults (0.4 pip
// spread, 0.2 pip slippage per side, $3.5 commission per lot per side). Set
// FORWARD_TEST_RULES to five 0/1 digits, one per rule in the Strategy Builder
// order, to match whichever rules you validated, for example "11101".
export function readForwardTestConfig(): ForwardTestConfig {
  const rules = (process.env.FORWARD_TEST_RULES ?? "11111").trim();
  if (!/^[01]{5}$/.test(rules)) {
    throw new Error(
      'FORWARD_TEST_RULES must be five 0/1 digits, for example "11111".',
    );
  }
  return {
    enabledRules: [...rules].map((digit) => digit === "1"),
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

// Same recursion as the backtest engine: seed with a simple average of the
// first `period` closes, then smooth. Callers pass a few hundred candles so
// the seed no longer matters.
function emaLast(values: number[], period: number) {
  const multiplier = 2 / (period + 1);
  let average =
    values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (let i = period; i < values.length; i += 1) {
    average = (values[i] - average) * multiplier + average;
  }
  return average;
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

const FORWARD_TEST_MIN_CANDLES = 300;
const FORWARD_TEST_CANDLE_WINDOW = 500;

export async function syncForwardTestTrades(options?: {
  accountBalanceUsd?: number;
  maxRiskPercent?: number;
}) {
  const accountBalanceUsd = options?.accountBalanceUsd ?? 10_000;
  const maxRiskPercent = options?.maxRiskPercent ?? 1;
  const positionRiskUsd = (accountBalanceUsd * maxRiskPercent) / 100;
  const config = readForwardTestConfig();
  const rulesLabel = config.enabledRules
    .map((enabled) => (enabled ? "1" : "0"))
    .join("");

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // 1. Progress and settle all open paper trades across all sessions
    const settledCount = await progressOpenTrades(client);

    // 2. Scan pairs for active setups on completed 1H candles
    const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"] as const;
    let newTradesCount = 0;
    const details: Array<{
      symbol: string;
      action:
        | "OPENED"
        | "SKIPPED_ALREADY_OPEN"
        | "SKIPPED_COST_TOO_HIGH"
        | "NO_SIGNAL"
        | "INSUFFICIENT_DATA"
        | "STALE_DATA";
      direction?: string;
      tradeId?: string;
    }> = [];

    for (const symbol of pairs) {
      // Check if an open trade already exists for this pair in forward test
      const openCheck = await client.query(
        `SELECT id FROM paper_trades
         WHERE session_id = $1 AND symbol = $2 AND status = 'OPEN'`,
        [FORWARD_TEST_SESSION_ID, symbol],
      );

      if ((openCheck.rowCount ?? 0) > 0) {
        details.push({ symbol, action: "SKIPPED_ALREADY_OPEN" });
        continue;
      }

      // Fetch completed hourly candles for this pair. A few hundred are needed
      // so the EMAs match the ones the backtest uses.
      const candleRes = await client.query<{
        candle_time: Date;
        open: string;
        high: string;
        low: string;
        close: string;
      }>(
        `SELECT candle_time, open::text, high::text, low::text, close::text
         FROM market_candles
         WHERE symbol = $1 AND timeframe = '1h'
           AND candle_time + interval '1 hour' <= now()
         ORDER BY candle_time DESC
         LIMIT ${FORWARD_TEST_CANDLE_WINDOW}`,
        [symbol],
      );

      const rawCandles = candleRes.rows.reverse();
      if (rawCandles.length < FORWARD_TEST_MIN_CANDLES) {
        details.push({ symbol, action: "INSUFFICIENT_DATA" });
        continue;
      }

      const candles = rawCandles.map((c) => ({
        time: c.candle_time.toISOString(),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
      }));

      const signalIndex = candles.length - 1;
      const lastCandle = candles[signalIndex];

      // Never open a trade on an old candle. If the data feed stalls, the
      // newest stored candle can be hours old, and its close is not a price
      // anyone could trade at now.
      const completedAt = Date.parse(lastCandle.time) + 3_600_000;
      const ageMinutes = (Date.now() - completedAt) / 60_000;
      if (ageMinutes > config.maxSignalAgeMinutes) {
        details.push({ symbol, action: "STALE_DATA" });
        continue;
      }

      const closes = candles.map((c) => c.close);
      const ruleDecision = evaluateLondonMomentumRules({
        candles,
        signalIndex,
        ema20: emaLast(closes, 20),
        ema50: emaLast(closes, 50),
        enabledRules: config.enabledRules,
      });

      if (
        ruleDecision.direction !== "BUY" &&
        ruleDecision.direction !== "SELL"
      ) {
        details.push({ symbol, action: "NO_SIGNAL" });
        continue;
      }

      const side = ruleDecision.direction === "BUY" ? "Long" : "Short";
      const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
      const marketPrice = lastCandle.close;
      const swing = candles.slice(
        Math.max(0, signalIndex - 4),
        signalIndex + 1,
      );
      const stop =
        side === "Long"
          ? Math.min(...swing.map((c) => c.low)) - pip
          : Math.max(...swing.map((c) => c.high)) + pip;
      const riskDistance = Math.abs(marketPrice - stop);
      if (riskDistance < pip) {
        details.push({ symbol, action: "NO_SIGNAL" });
        continue;
      }

      const riskPips = riskDistance / pip;
      const costPips = forwardTestCostPips(symbol, marketPrice, config);
      // The paper-trade table requires the target to stay beyond the entry.
      // A trade whose costs eat more than the whole 2R reward is not worth
      // taking, and cannot be stored.
      if (costPips >= riskPips * 2) {
        details.push({ symbol, action: "SKIPPED_COST_TOO_HIGH" });
        continue;
      }

      // Costs are paid up front: the entry is moved against the trade by the
      // full round-trip cost, so profit and loss on the paper trade match the
      // backtest, which subtracts the same costs at the exit.
      const entry =
        side === "Long"
          ? marketPrice + costPips * pip
          : marketPrice - costPips * pip;
      const target =
        side === "Long"
          ? marketPrice + riskDistance * 2
          : marketPrice - riskDistance * 2;
      const pipValueUsdPerLot = symbol.endsWith("JPY")
        ? (100_000 * pip) / marketPrice
        : 100_000 * pip;
      const lots = Number(
        Math.max(
          0.01,
          positionRiskUsd / (riskPips * pipValueUsdPerLot),
        ).toFixed(2),
      );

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
          rawCandles[rawCandles.length - 1].candle_time,
          `Automated forward test: London Momentum ${side} signal on the ${lastCandle.time} 1H candle. Rules ${rulesLabel}. Target 2R. Entry includes ${costPips.toFixed(2)} pips of modeled costs (spread ${config.spreadPips}, slippage ${config.slippagePips} per side, commission $${config.commissionPerLotPerSideUsd} per lot per side).`,
        ],
      );

      newTradesCount += 1;
      details.push({
        symbol,
        action: "OPENED",
        direction: ruleDecision.direction,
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
