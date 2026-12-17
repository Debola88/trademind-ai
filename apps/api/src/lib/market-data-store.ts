import { Pool } from "pg";
import type { PoolClient } from "pg";
import {
  INSTRUMENT_SYMBOLS,
  isInstrumentSymbol,
  isReferenceSymbol,
  requireInstrument,
} from "@trademind/shared/instruments/registry";
import { fetchProviderCandles, providerLabel } from "./market-data/providers";
import { cacheSince, cachedForTester } from "./market-data/tester-cache";

/** Every market with stored candles: the instrument registry's symbols. */
export const marketSymbols = INSTRUMENT_SYMBOLS;

export const marketTimeframes = ["15min", "1h", "4h", "1day"] as const;

/** A registry symbol ("EUR/USD", "XAU/USD", "US500") or a signal-only reference market ("US10Y"); check with isMarketSymbol. */
export type MarketSymbol = string;

export function isMarketSymbol(value: unknown): value is MarketSymbol {
  return isInstrumentSymbol(value) || isReferenceSymbol(value);
}

/** The stored-candle `source` label for a market (each market has one data source). */
export function candleSource(symbol: MarketSymbol) {
  return providerLabel(requireInstrument(symbol).dataSource);
}
export type MarketTimeframe = (typeof marketTimeframes)[number];

/**
 * Keep enough hourly candles for the 90-day holdout backtest and its warm-up,
 * while bounding the faster and slower chart timeframes to a finite history.
 * 15-minute history covers about 1.5 years so 15-minute entry strategies can
 * be walk-forward tested.
 */
export const marketCandleRetentionLimits: Record<MarketTimeframe, number> = {
  "15min": 40_000,
  "1h": 10_000,
  "4h": 1_500,
  "1day": 1_000,
};

export type StoredCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

type StoredCandleRow = {
  candle_time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  source: string;
  updated_at: Date;
  fetched_at: Date | null;
};

type PoolGlobal = typeof globalThis & {
  marketDataPool?: Pool;
  marketDataBulkPool?: Pool;
  jobPool?: Pool;
};

/** How long a query may wait for its turn on the single connection before giving up. */
export const QUERY_QUEUE_WAIT_MS = 20_000;

export class DatabaseBusyError extends Error {
  constructor() {
    super("The database is busy right now. Try again in a moment.");
    this.name = "DatabaseBusyError";
  }
}

/**
 * Connections each server keeps for page requests. The database is reached
 * through Neon's connection pooler (thousands of client connections; about 900
 * on the database itself), so a few per server is safe and lets a page's
 * queries run side by side instead of one after another.
 */
export const PAGE_POOL_SIZE = 3;

/**
 * Makes `pool.query` take turns: at most `slots` run at once, the rest wait
 * here. pg gives a query waiting for a free connection the same 5-second limit
 * as connecting, so a page starting more queries than connections could see
 * the later ones fail on a slow day. Queued here instead, each waits its turn
 * (up to QUERY_QUEUE_WAIT_MS) and reaches pg only when a connection is free;
 * connecting still fails after 5 seconds, so an outage is reported as quickly
 * as before. Clients taken with `pool.connect()` (transactions) take a
 * connection directly; jobs use their own pool (getJobPool).
 */
export function queueQueries<T extends Pick<Pool, "query">>(pool: T, waitMs = QUERY_QUEUE_WAIT_MS, slots = 1): T {
  const run = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
  let active = 0;
  const waiting: Array<() => void> = [];
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };
  const acquire = () =>
    new Promise<void>((resolve, reject) => {
      if (active < slots) {
        active += 1;
        resolve();
        return;
      }
      let gaveUp = false;
      const timer = setTimeout(() => {
        gaveUp = true;
        reject(new DatabaseBusyError());
      }, waitMs);
      waiting.push(() => {
        clearTimeout(timer);
        // A query that gave up passes its slot straight on.
        if (gaveUp) release();
        else resolve();
      });
    });
  (pool as { query: unknown }).query = async (...args: unknown[]) => {
    // Callback style is passed straight through (nothing here uses it).
    if (typeof args[args.length - 1] === "function") return run(...args);
    await acquire();
    try {
      return await run(...args);
    } finally {
      release();
    }
  };
  return pool;
}

export function getPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured on the server.");
  }

  const sharedGlobal = globalThis as PoolGlobal;
  sharedGlobal.marketDataPool ??= queueQueries(
    new Pool({
      connectionString,
      max: PAGE_POOL_SIZE,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 5_000,
      statement_timeout: 4_000,
    }),
    QUERY_QUEUE_WAIT_MS,
    // One slot fewer than connections: a transaction (pool.connect) can always get one.
    PAGE_POOL_SIZE - 1,
  );
  return sharedGlobal.marketDataPool;
}

/**
 * The connection background jobs hold for their whole run (they keep an
 * advisory lock on it). Separate from the pages' pool: a server can serve page
 * requests while a job runs, and with one shared connection those requests had
 * to wait for the job and failed after 5 seconds. Same limits as the shared pool.
 */
export function getJobPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured on the server.");
  }
  const sharedGlobal = globalThis as PoolGlobal;
  sharedGlobal.jobPool ??= new Pool({
    connectionString,
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
    statement_timeout: 4_000,
  });
  return sharedGlobal.jobPool;
}

const SAVE_CHUNK_SIZE = 5_000;

function upsertCandleChunk(
  client: PoolClient,
  symbol: MarketSymbol,
  timeframe: MarketTimeframe,
  candles: StoredCandle[],
  source: string,
) {
  return client.query(
    `INSERT INTO market_candles
      (symbol, timeframe, candle_time, open, high, low, close, source)
     SELECT candle.symbol, candle.timeframe, candle.candle_time,
            candle.open, candle.high, candle.low, candle.close, $8
     FROM UNNEST(
       $1::text[], $2::text[], $3::timestamptz[],
       $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[]
     ) AS candle(symbol, timeframe, candle_time, open, high, low, close)
     ON CONFLICT (symbol, timeframe, candle_time) DO UPDATE SET
       open = EXCLUDED.open,
       high = EXCLUDED.high,
       low = EXCLUDED.low,
       close = EXCLUDED.close,
       source = EXCLUDED.source,
       updated_at = now()`,
    [
      candles.map(() => symbol),
      candles.map(() => timeframe),
      candles.map((candle) => candle.time),
      candles.map((candle) => candle.open),
      candles.map((candle) => candle.high),
      candles.map((candle) => candle.low),
      candles.map((candle) => candle.close),
      source,
    ],
  );
}

/**
 * A separate pool for large read-only queries (years of candles). The shared
 * pool above cuts queries at 5 seconds, which is right for page requests but
 * too short to read tens of thousands of candles.
 */
function getBulkPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured on the server.");
  }
  const sharedGlobal = globalThis as PoolGlobal;
  sharedGlobal.marketDataBulkPool ??= new Pool({
    connectionString,
    max: 2,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 30_000,
    statement_timeout: 25_000,
  });
  return sharedGlobal.marketDataBulkPool;
}

/**
 * All stored candles for a market and timeframe, from its own data source, from `sinceMs` on,
 * oldest first. Used by the strategy tester.
 */
export function getCandlesForTester(options: {
  symbol: MarketSymbol;
  timeframe: MarketTimeframe;
  sinceMs?: number;
}) {
  // Repeated downloads of the same market within minutes are answered from memory (see tester-cache.ts).
  const sinceMs = cacheSince(options.sinceMs);
  return cachedForTester(`${options.symbol}|${options.timeframe}|${sinceMs ?? "all"}`, () =>
    readCandlesForTester({ ...options, sinceMs }),
  );
}

/** The same read straight from the database, never cached or rounded: for sealed, verified tests. */
export async function readCandlesForTester(options: {
  symbol: MarketSymbol;
  timeframe: MarketTimeframe;
  sinceMs?: number;
}) {
  const since = options.sinceMs !== undefined && Number.isFinite(options.sinceMs)
    ? new Date(options.sinceMs)
    : null;
  const result = await getBulkPool().query<StoredCandleRow>(
    `SELECT candle_time, open::text, high::text, low::text, close::text
     FROM market_candles
     WHERE symbol = $1 AND timeframe = $2 AND source = $4
       AND ($3::timestamptz IS NULL OR candle_time >= $3)
     ORDER BY candle_time`,
    [options.symbol, options.timeframe, since, candleSource(options.symbol)],
  );
  return result.rows.map((row) => ({
    time: row.candle_time.toISOString(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
  }));
}

export async function saveCandles(
  symbol: MarketSymbol,
  timeframe: MarketTimeframe,
  candles: StoredCandle[],
  source: string,
) {
  if (candles.length === 0) {
    return {
      savedCount: 0,
      deletedOldCandles: 0,
      retentionLimit: marketCandleRetentionLimits[timeframe],
    };
  }

  const pool = getPool();
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    // Upsert in chunks so each statement stays inside the pool's statement
    // timeout even for large backfills; all chunks share one transaction.
    let savedRows = 0;
    for (let start = 0; start < candles.length; start += SAVE_CHUNK_SIZE) {
      const chunk = candles.slice(start, start + SAVE_CHUNK_SIZE);
      const saved = await upsertCandleChunk(client, symbol, timeframe, chunk, source);
      savedRows += saved.rowCount ?? chunk.length;
    }
    const saved = { rowCount: savedRows };

    // Keep only the newest N candles for this pair/timeframe. This runs in the
    // same transaction as the upsert so a refresh cannot leave partial cleanup.
    const retentionLimit = marketCandleRetentionLimits[timeframe];
    const pruned = await client.query(
      `WITH cutoff AS (
         SELECT candle_time
         FROM market_candles
         WHERE symbol = $1 AND timeframe = $2
         ORDER BY candle_time DESC
         LIMIT 1 OFFSET $3::integer
       )
       DELETE FROM market_candles
       WHERE symbol = $1 AND timeframe = $2
         AND candle_time < (SELECT candle_time FROM cutoff)`,
      [symbol, timeframe, retentionLimit - 1],
    );

    await client.query(
      `INSERT INTO market_candle_syncs
         (symbol, timeframe, latest_candle_time, candles_stored, source)
       SELECT $1, $2, MAX(candle_time),
              COUNT(*)::bigint, $3
       FROM market_candles
       WHERE symbol = $1 AND timeframe = $2
       ON CONFLICT (symbol, timeframe) DO UPDATE SET
         latest_candle_time = EXCLUDED.latest_candle_time,
         candles_stored = EXCLUDED.candles_stored,
         source = EXCLUDED.source,
         synced_at = now()`,
      [symbol, timeframe, source],
    );
    await client.query("COMMIT");
    return {
      savedCount: saved.rowCount ?? candles.length,
      deletedOldCandles: pruned.rowCount ?? 0,
      retentionLimit,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Stored candles between two times, oldest first: the window a trade chart shows. */
export async function getCandlesBetween(options: { symbol: MarketSymbol; timeframe: MarketTimeframe; from: Date; to: Date; limit?: number }) {
  const limit = Math.min(Math.max(options.limit ?? 600, 1), 2000);
  const result = await getPool().query<StoredCandleRow>(
    `SELECT candle_time, open::text, high::text, low::text, close::text
       FROM market_candles
      WHERE symbol = $1 AND timeframe = $2 AND source = $5 AND candle_time >= $3 AND candle_time <= $4
      ORDER BY candle_time
      LIMIT $6`,
    [options.symbol, options.timeframe, options.from, options.to, candleSource(options.symbol), limit],
  );
  return result.rows.map((row) => ({
    time: row.candle_time.toISOString(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
  }));
}

export type StoredHistory = { from: string; latestCandleAt: string };

/**
 * How much history each market has: the first daily candle, and the latest
 * candle of any timeframe. Markets without daily candles are left out: they
 * cannot be tested or run yet.
 */
export async function storedHistory(symbols: readonly string[]): Promise<Map<string, StoredHistory>> {
  const result = await getPool().query<{ symbol: string; first_daily: Date; latest: Date }>(
    `SELECT symbol,
            MIN(candle_time) FILTER (WHERE timeframe = '1day') AS first_daily,
            MAX(candle_time) AS latest
       FROM market_candles
      WHERE symbol = ANY($1::text[])
      GROUP BY symbol
     HAVING COUNT(*) FILTER (WHERE timeframe = '1day') > 0`,
    [symbols],
  );
  return new Map(result.rows.map((row) => [row.symbol, { from: row.first_daily.toISOString(), latestCandleAt: row.latest.toISOString() }]));
}

export async function getCandles(options: {
  symbol: MarketSymbol;
  timeframe: MarketTimeframe;
  days?: number;
  limit?: number;
}) {
  const { symbol, timeframe, days, limit = 500 } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20_000) {
    throw new Error("Candle query limit is outside the supported range.");
  }
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 3650)) {
    throw new Error("Historical range must be an integer between 1 and 3650 days.");
  }

  const result = await getPool().query<StoredCandleRow>(
    `SELECT candle.candle_time, candle.open::text, candle.high::text,
            candle.low::text, candle.close::text, candle.source,
            candle.updated_at, sync.synced_at AS fetched_at
     FROM market_candles AS candle
     LEFT JOIN market_candle_syncs AS sync
       ON sync.symbol = candle.symbol AND sync.timeframe = candle.timeframe
     WHERE candle.symbol = $1
       AND candle.timeframe = $2
       AND candle.source = $5
       AND ($3::integer IS NULL OR candle.candle_time >= now() - ($3::integer * interval '1 day'))
     ORDER BY candle.candle_time DESC
     LIMIT $4`,
    [symbol, timeframe, days ?? null, limit, candleSource(symbol)],
  );
  const rows = result.rows.reverse();
  const candles = rows.map((row) => ({
    time: row.candle_time.toISOString(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
  }));
  const sources = [...new Set(rows.map((row) => row.source))];

  return {
    candles,
    source:
      sources.length > 1
        ? `Mixed providers: ${sources.join(", ")}`
        : sources[0] ?? null,
    updatedAt: rows.at(-1)?.updated_at.toISOString() ?? null,
    fetchedAt: rows.at(-1)?.fetched_at?.toISOString() ?? null,
  };
}

export type StoredCandles = Awaited<ReturnType<typeof getCandles>>;

/**
 * The latest `limit` candles of one timeframe for many markets, in a single
 * query (the serverless pool has one connection, so one query per market
 * would queue). Markets without candles are left out.
 */
export async function getLatestCandlesForMarkets(symbols: readonly MarketSymbol[], timeframe: MarketTimeframe, limit = 500): Promise<Map<string, StoredCandles>> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 2_000) throw new Error("Candle query limit is outside the supported range.");
  const result = await getPool().query<StoredCandleRow & { symbol: string }>(
    `SELECT market.symbol, candle.candle_time, candle.open::text, candle.high::text,
            candle.low::text, candle.close::text, candle.source,
            candle.updated_at, sync.synced_at AS fetched_at
       FROM unnest($1::text[], $2::text[]) AS market(symbol, source)
       CROSS JOIN LATERAL (
         SELECT m.candle_time, m.open, m.high, m.low, m.close, m.source, m.updated_at
           FROM market_candles AS m
          WHERE m.symbol = market.symbol AND m.timeframe = $3 AND m.source = market.source
          ORDER BY m.candle_time DESC
          LIMIT $4
       ) AS candle
       LEFT JOIN market_candle_syncs AS sync
         ON sync.symbol = market.symbol AND sync.timeframe = $3`,
    [symbols, symbols.map((symbol) => candleSource(symbol)), timeframe, limit],
  );
  const bySymbol = new Map<string, Array<StoredCandleRow & { symbol: string }>>();
  for (const row of result.rows) {
    const rows = bySymbol.get(row.symbol) ?? [];
    rows.push(row);
    bySymbol.set(row.symbol, rows);
  }
  const markets = new Map<string, StoredCandles>();
  for (const [symbol, rows] of bySymbol) {
    rows.sort((a, b) => a.candle_time.getTime() - b.candle_time.getTime());
    const latest = rows.at(-1)!;
    markets.set(symbol, {
      candles: rows.map((row) => ({ time: row.candle_time.toISOString(), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close) })),
      source: latest.source,
      updatedAt: latest.updated_at.toISOString(),
      fetchedAt: latest.fetched_at?.toISOString() ?? null,
    });
  }
  return markets;
}

export async function ingestProviderCandles(options: {
  symbol: MarketSymbol;
  timeframe: MarketTimeframe;
  count: number;
  /** Backfills store whatever history the provider has and report the gap;
   *  routine refreshes still fail on a large shortfall. */
  allowShortfall?: boolean;
}) {
  const instrument = requireInstrument(options.symbol);
  const provider = providerLabel(instrument.dataSource);
  const { candles, skippedInvalidCandleTimes } = await fetchProviderCandles(
    instrument,
    options.timeframe,
    options.count,
  );
  if (candles.length === 0) {
    throw new Error(
      `${provider} returned no ${options.symbol} ${options.timeframe} candles. Check your data access for this market.`,
    );
  }
  // A handful of missing candles (skipped bad bars, or a provider that stops
  // paging near the end of its history) should not discard thousands of good
  // ones. A large shortfall still fails, because that usually means a data plan
  // limit or too little history for the request.
  const shortfallCandles = options.count - candles.length;
  const allowedShortfall = Math.max(10, Math.ceil(options.count * 0.01));
  if (shortfallCandles > allowedShortfall && !options.allowShortfall) {
    throw new Error(
      `${provider} returned only ${candles.length} of ${options.count} requested candles (${candles[0].time} to ${candles[candles.length - 1].time}). Check your data access and requested history.`,
    );
  }
  if (shortfallCandles > 0) {
    console.warn(
      `Stored ${candles.length} of ${options.count} requested ${options.symbol} ${options.timeframe} candles.`,
    );
  }

  const saveResult = await saveCandles(
    options.symbol,
    options.timeframe,
    candles,
    provider,
  );
  if (skippedInvalidCandleTimes.length > 0) {
    console.warn(
      `Skipped ${skippedInvalidCandleTimes.length} invalid ${options.symbol} ${options.timeframe} candle(s) from ${provider}: ${skippedInvalidCandleTimes.slice(0, 20).join(", ")}`,
    );
  }
  return {
    candlesStored: saveResult.savedCount,
    oldCandlesDeleted: saveResult.deletedOldCandles,
    retentionLimit: saveResult.retentionLimit,
    requestedCandles: options.count,
    firstCandleAt: candles[0].time,
    lastCandleAt: candles[candles.length - 1].time,
    shortfallCandles,
    skippedInvalidCandles: skippedInvalidCandleTimes.length,
    skippedInvalidCandleTimes: skippedInvalidCandleTimes.slice(0, 20),
  };
}
