import { Pool } from "pg";
import type { PoolClient } from "pg";

export const marketSymbols = [
  "EUR/USD",
  "GBP/USD",
  "USD/JPY",
  "AUD/USD",
] as const;

export const marketTimeframes = ["15min", "1h", "4h", "1day"] as const;

export type MarketSymbol = (typeof marketSymbols)[number];
export type MarketTimeframe = (typeof marketTimeframes)[number];

/**
 * Keep enough hourly candles for the 90-day holdout backtest and its warm-up,
 * while bounding the faster and slower chart timeframes to a finite history.
 */
export const marketCandleRetentionLimits: Record<MarketTimeframe, number> = {
  "15min": 3_000,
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
};

type PoolGlobal = typeof globalThis & {
  marketDataPool?: Pool;
};

export function getPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured on the server.");
  }

  const sharedGlobal = globalThis as PoolGlobal;
  sharedGlobal.marketDataPool ??= new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  return sharedGlobal.marketDataPool;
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
    const saved = await client.query(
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
    `SELECT candle_time, open::text, high::text, low::text, close::text,
            source, updated_at
     FROM market_candles
     WHERE symbol = $1
       AND timeframe = $2
       AND ($3::integer IS NULL OR candle_time >= now() - ($3::integer * interval '1 day'))
     ORDER BY candle_time DESC
     LIMIT $4`,
    [symbol, timeframe, days ?? null, limit],
  );
  const rows = result.rows.reverse();
  const candles = rows.map((row) => ({
    time: row.candle_time.toISOString(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
  }));

  return {
    candles,
    source: rows.at(-1)?.source ?? null,
    updatedAt: rows.at(-1)?.updated_at.toISOString() ?? null,
  };
}

export async function ingestProviderCandles(options: {
  symbol: MarketSymbol;
  timeframe: MarketTimeframe;
  count: number;
}) {
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    throw new Error("TWELVE_DATA_API_KEY is not configured on the server.");
  }

  const collected = new Map<string, StoredCandle>();
  const skippedTimes = new Set<string>();
  let endDate: string | undefined;
  let earliestSeen: string | undefined;
  let paginationStalled = false;

  while (collected.size < options.count) {
    const batchSize = Math.min(5000, options.count - collected.size);
    const url = new URL("https://api.twelvedata.com/time_series");
    url.searchParams.set("symbol", options.symbol);
    url.searchParams.set("interval", options.timeframe);
    url.searchParams.set("outputsize", String(batchSize));
    url.searchParams.set("order", "DESC");
    url.searchParams.set("timezone", "UTC");
    url.searchParams.set("apikey", apiKey);
    if (endDate) {
      url.searchParams.set("end_date", endDate);
    }

    const response = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(
        `Twelve Data could not fetch ${options.symbol} ${options.timeframe} candles (HTTP ${response.status}).`,
      );
    }

    const payload: unknown = await response.json();
    if (
      !payload ||
      typeof payload !== "object" ||
      !("values" in payload) ||
      !Array.isArray(payload.values)
    ) {
      const message =
        payload &&
        typeof payload === "object" &&
        "message" in payload &&
        typeof payload.message === "string"
          ? payload.message
          : "The provider returned no candle values.";
      throw new Error(`Twelve Data history request failed: ${message}`);
    }

    const rows = payload.values.map(parseProviderCandle);
    if (rows.length === 0) {
      break;
    }
    const batchEarliest = rows.reduce(
      (earliest, row) => (row.time < earliest ? row.time : earliest),
      rows[0].time,
    );
    if (earliestSeen && batchEarliest >= earliestSeen) {
      // The provider sent nothing older than what is already collected, so
      // asking again would only loop. Stop paging and keep the valid candles
      // gathered so far; the shortfall check below decides whether that is
      // close enough to what was requested.
      paginationStalled = true;
      break;
    }
    earliestSeen = batchEarliest;
    for (const row of rows) {
      if (row.candle) {
        collected.set(row.time, row.candle);
      } else {
        skippedTimes.add(row.time);
      }
    }

    // Judge "end of history" by the rows the provider sent, not by how many
    // survived validation, so a skipped bad candle cannot end the import early.
    if (rows.length < batchSize) {
      break;
    }

    const nextEnd = new Date(Date.parse(batchEarliest) - 1000);
    endDate = nextEnd.toISOString().replace("T", " ").slice(0, 19);
  }

  const candles = [...collected.values()]
    .sort((left, right) => left.time.localeCompare(right.time))
    .slice(-options.count);
  if (candles.length === 0) {
    throw new Error("Twelve Data returned no historical candles to store.");
  }
  // A handful of missing candles (skipped bad bars, or a provider that stops
  // paging near the end of its history) should not discard thousands of good
  // ones. A large shortfall still fails, because that usually means a data plan
  // limit or too little history for the request.
  const shortfallCandles = options.count - candles.length;
  const allowedShortfall = Math.max(10, Math.ceil(options.count * 0.01));
  if (shortfallCandles > allowedShortfall) {
    throw new Error(
      `Twelve Data returned only ${candles.length} of ${options.count} requested candles. Check your data plan and requested history.`,
    );
  }
  if (shortfallCandles > 0) {
    console.warn(
      `Stored ${candles.length} of ${options.count} requested ${options.symbol} ${options.timeframe} candles${paginationStalled ? " (the provider stopped returning older candles)" : ""}.`,
    );
  }

  const saveResult = await saveCandles(
    options.symbol,
    options.timeframe,
    candles,
    "Twelve Data",
  );
  const skippedInvalidCandleTimes = [...skippedTimes].sort();
  if (skippedInvalidCandleTimes.length > 0) {
    console.warn(
      `Skipped ${skippedInvalidCandleTimes.length} invalid ${options.symbol} ${options.timeframe} candle(s) from Twelve Data: ${skippedInvalidCandleTimes.slice(0, 20).join(", ")}`,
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

type ParsedProviderCandle = {
  time: string;
  candle: StoredCandle | null;
};

// A candle whose OHLC values are impossible (for example a high below the close)
// is a bad bar from the provider, not a reason to abandon a whole import. It is
// returned with candle: null so the caller can skip it and report it. A response
// that is not shaped like a candle at all still throws, because that means the
// provider's format changed and nothing from it can be trusted.
function parseProviderCandle(value: unknown): ParsedProviderCandle {
  if (!value || typeof value !== "object") {
    throw new Error("Twelve Data returned an invalid candle.");
  }
  const candle = value as Record<string, unknown>;
  const time = candle.datetime;
  if (
    typeof time !== "string" ||
    typeof candle.open !== "string" ||
    typeof candle.high !== "string" ||
    typeof candle.low !== "string" ||
    typeof candle.close !== "string"
  ) {
    throw new Error("Twelve Data returned a candle with invalid fields.");
  }
  const isoTime = time.replace(" ", "T");
  const normalizedTime =
    /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime) ? isoTime : `${isoTime}Z`;
  const timestamp = Date.parse(normalizedTime);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`Twelve Data returned an invalid candle time: ${time}.`);
  }
  const open = Number(candle.open);
  const high = Number(candle.high);
  const low = Number(candle.low);
  const close = Number(candle.close);
  const isoTimestamp = new Date(timestamp).toISOString();
  const valid =
    [open, high, low, close].every(
      (price) => Number.isFinite(price) && price > 0,
    ) &&
    !(high < Math.max(open, close, low)) &&
    !(low > Math.min(open, close, high));
  return {
    time: isoTimestamp,
    candle: valid ? { time: isoTimestamp, open, high, low, close } : null,
  };
}
