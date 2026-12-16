import { loadProjectEnv, timeframesForSymbol } from "./refresh-market-data.mjs";
import { getInstrument, INSTRUMENT_SYMBOLS, REFERENCE_SYMBOLS } from "../../../packages/shared/src/instruments/registry.mjs";

await loadProjectEnv();

const apiBaseUrl = (process.env.MARKET_DATA_API_URL ?? "http://localhost:3000")
  .replace(/\/+$/, "");
const secret = process.env.MARKET_DATA_INGEST_SECRET;
const count = Number(process.argv[2] ?? "5000");
const delayMs = Number(process.env.MARKET_DATA_BACKFILL_DELAY_MS ?? "8000");
// MARKET_DATA_BACKFILL_SYMBOLS="XAU/USD,US500" chooses the markets (any registry
// symbol); without it every market is backfilled. Only Tiingo requests are
// spaced out (MARKET_DATA_BACKFILL_DELAY_MS) and count towards its hourly
// limit: every market is 37 Tiingo requests, so while the scheduled refresh is
// also running, backfill only the markets that need it.
const symbols = process.env.MARKET_DATA_BACKFILL_SYMBOLS?.trim()
  ? process.env.MARKET_DATA_BACKFILL_SYMBOLS.split(",").map((value) => value.trim()).filter(Boolean)
  : [...INSTRUMENT_SYMBOLS, ...REFERENCE_SYMBOLS];
const unknownSymbols = symbols.filter((symbol) => !INSTRUMENT_SYMBOLS.includes(symbol) && !REFERENCE_SYMBOLS.includes(symbol));
if (unknownSymbols.length > 0) {
  throw new Error(`MARKET_DATA_BACKFILL_SYMBOLS has unknown markets: ${unknownSymbols.join(", ")}. Known: ${[...INSTRUMENT_SYMBOLS, ...REFERENCE_SYMBOLS].join(", ")}`);
}
const allTimeframes = ["15min", "1h", "4h", "1day"];
// Never request more candles than the app keeps (marketCandleRetentionLimits
// in src/lib/market-data-store.ts); anything beyond that is deleted again.
// The ingest endpoint's backfill mode accepts 200 to 40,000 candles.
const maxUsefulCount = { "15min": 40000, "1h": 10000, "4h": 1500, "1day": 1000 };
const requestedTimeframes = process.env.MARKET_DATA_BACKFILL_TIMEFRAMES?.trim();
const timeframes = requestedTimeframes
  ? requestedTimeframes.split(",").map((value) => value.trim()).filter(Boolean)
  : allTimeframes;
const unknownTimeframes = timeframes.filter((value) => !allTimeframes.includes(value));
if (unknownTimeframes.length > 0) {
  throw new Error(
    `MARKET_DATA_BACKFILL_TIMEFRAMES contains unknown interval(s): ${unknownTimeframes.join(", ")}. Valid values: ${allTimeframes.join(", ")}`,
  );
}

if (!secret) {
  throw new Error("Set MARKET_DATA_INGEST_SECRET before running the backfill.");
}
if (!Number.isInteger(count) || count < 2000 || count > 40000) {
  throw new Error("Choose a candle count between 2000 and 40000.");
}
if (!Number.isInteger(delayMs) || delayMs < 0) {
  throw new Error("MARKET_DATA_BACKFILL_DELAY_MS must be a non-negative integer.");
}
// Crypto and stocks have no 15-minute candles (see timeframesForSymbol).
const jobs = symbols.flatMap((symbol) =>
  timeframesForSymbol(symbol, timeframes).map((timeframe) => ({ symbol, timeframe })),
);
const usesTiingo = (symbol) => getInstrument(symbol).dataSource.startsWith("tiingo");

const start = process.env.MARKET_DATA_BACKFILL_START?.trim();
let firstJob = 0;
if (start) {
  firstJob = jobs.findIndex((job) => `${job.symbol} ${job.timeframe}` === start);
  if (firstJob === -1) {
    throw new Error(
      `MARKET_DATA_BACKFILL_START must look like "USD/JPY 1h". Valid values: ${jobs
        .map((job) => `${job.symbol} ${job.timeframe}`)
        .join(", ")}`,
    );
  }
  console.log(`Resuming at ${start}; ${firstJob} earlier combination(s) skipped.`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let completedRequests = 0;
for (const { symbol, timeframe } of jobs.slice(firstJob)) {
  if (usesTiingo(symbol) && completedRequests > 0 && delayMs > 0) {
    await sleep(delayMs);
  }

  const response = await fetch(`${apiBaseUrl}/api/market/ingest`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      symbol,
      timeframe,
      count: Math.min(count, maxUsefulCount[timeframe]),
      mode: "backfill",
    }),
    signal: AbortSignal.timeout(300_000),
  });
  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      `Backfill failed for ${symbol} ${timeframe}: ${result.error ?? `HTTP ${response.status}`}. Pairs completed before this one remain stored; rerunning is safe.`,
    );
  }

  console.log(
    `${symbol} ${timeframe}: upserted ${result.candlesStored} candles; deleted ${result.oldCandlesDeleted ?? 0} old candle(s); retention limit ${result.retentionLimit ?? "configured"} (${result.firstCandleAt} → ${result.lastCandleAt})`,
  );
  if (result.shortfallCandles > 0) {
    console.warn(
      `  note: ${result.shortfallCandles} fewer candle(s) than requested were available`,
    );
  }
  if (result.skippedInvalidCandles > 0) {
    console.warn(
      `  skipped ${result.skippedInvalidCandles} invalid candle(s): ${result.skippedInvalidCandleTimes.join(", ")}`,
    );
  }
  if (usesTiingo(symbol)) completedRequests += 1;
}