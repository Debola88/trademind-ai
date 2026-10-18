import type { PoolClient } from "pg";
import { getPool } from "@/lib/market-data-store";
import { calculatePaperTradePnl } from "@/lib/paper-trade-math.mjs";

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

async function progressOpenTrades(client: PoolClient, sessionId: string) {
  const openTrades = await client.query<PaperTradeRow>(
    `SELECT id, symbol, side, size_lots::text, entry_price::text,
            stop_price::text, target_price::text, current_price::text,
            status, opened_at, closed_at, close_price::text,
            pnl_usd::text, journal, last_candle_time
     FROM paper_trades
     WHERE session_id = $1 AND status = 'OPEN'
     FOR UPDATE`,
    [sessionId],
  );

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
      const stopTouched =
        trade.side === "Long" ? low <= stop : high >= stop;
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
          trade.side === "Long" ? Math.max(open, target) : Math.min(open, target);
        break;
      }
      currentPrice = Number(candle.close);
    }

    if (closePrice !== null) {
      await client.query(
        `UPDATE paper_trades
         SET current_price = $1, close_price = $1, pnl_usd = $2,
             status = 'CLOSED', closed_at = $3 + interval '1 hour',
             last_candle_time = $3
         WHERE id = $4`,
        [
          closePrice,
          calculatePnl(trade, closePrice),
          lastCandleTime,
          trade.id,
        ],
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
}

export async function listPaperTrades(sessionId: string) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await progressOpenTrades(client, sessionId);
    const result = await client.query<PaperTradeRow>(
      `SELECT id, symbol, side, size_lots::text, entry_price::text,
              stop_price::text, target_price::text, current_price::text,
              status, opened_at, closed_at, close_price::text,
              pnl_usd::text, journal, last_candle_time
       FROM paper_trades
       WHERE session_id = $1
       ORDER BY opened_at DESC`,
      [sessionId],
    );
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
  },
) {
  const result = await getPool().query(
    `INSERT INTO paper_trades
      (session_id, symbol, side, size_lots, entry_price, stop_price,
       target_price, current_price, last_candle_time)
     SELECT $1, $2, $3, $4, $5, $6, $7, $5,
            (SELECT MAX(candle_time) FROM market_candles
             WHERE symbol = $2 AND timeframe = '1h')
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
    ],
  );
  if (result.rowCount === 0) {
    throw new Error(`No stored hourly candle data is available for ${trade.symbol}.`);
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
       WHERE id = $1 AND session_id = $2
       FOR UPDATE`,
      [id, sessionId],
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
         WHERE id = $3 AND session_id = $4 AND status = 'OPEN'`,
        [closePrice, pnl, id, sessionId],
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
