const apiBaseUrl = (process.env.MARKET_DATA_API_URL ?? "http://localhost:3000")
  .replace(/\/+$/, "");
const secret = process.env.MARKET_DATA_INGEST_SECRET;
const count = Number(process.argv[2] ?? "5000");
const delayMs = Number(process.env.MARKET_DATA_BACKFILL_DELAY_MS ?? "8000");
const rateLimitWaitMs = Number(
  process.env.MARKET_DATA_BACKFILL_RATE_LIMIT_WAIT_MS ?? "65000",
);
const maxRateLimitRetries = 3;
const symbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
const timeframes = ["15min", "1h", "4h", "1day"];

if (!secret) {
  throw new Error("Set MARKET_DATA_INGEST_SECRET before running the backfill.");
}
if (!Number.isInteger(count) || count < 2000 || count > 20000) {
  throw new Error("Choose a candle count between 2000 and 20000.");
}
if (!Number.isInteger(delayMs) || delayMs < 0) {
  throw new Error("MARKET_DATA_BACKFILL_DELAY_MS must be a non-negative integer.");
}
if (!Number.isInteger(rateLimitWaitMs) || rateLimitWaitMs < 0) {
  throw new Error(
    "MARKET_DATA_BACKFILL_RATE_LIMIT_WAIT_MS must be a non-negative integer.",
  );
}

const jobs = symbols.flatMap((symbol) =>
  timeframes.map((timeframe) => ({ symbol, timeframe })),
);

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
  if (completedRequests > 0 && delayMs > 0) {
    await sleep(delayMs);
  }

  let attempt = 0;
  for (;;) {
    const response = await fetch(`${apiBaseUrl}/api/market/ingest`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ symbol, timeframe, count }),
      signal: AbortSignal.timeout(300_000),
    });
    const result = await response.json();

    if (response.ok) {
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
          `  skipped ${result.skippedInvalidCandles} invalid candle(s) from the provider: ${result.skippedInvalidCandleTimes.join(", ")}`,
        );
      }
      break;
    }

    const message = result.error ?? `HTTP ${response.status}`;
    if (message.includes("HTTP 429") && attempt < maxRateLimitRetries) {
      attempt += 1;
      console.warn(
        `${symbol} ${timeframe}: Twelve Data says too many requests. Waiting ${Math.round(rateLimitWaitMs / 1000)}s, then retrying (${attempt}/${maxRateLimitRetries}).`,
      );
      await sleep(rateLimitWaitMs);
      continue;
    }

    const rateLimited = message.includes("HTTP 429");
    throw new Error(
      `Backfill failed for ${symbol} ${timeframe}: ${message.replace(/\.$/, "")}.${
        rateLimited
          ? ` Twelve Data is still refusing requests, so you have probably used up today's credits. Check your usage on the Twelve Data dashboard, wait for the limit to reset, then resume with MARKET_DATA_BACKFILL_START="${symbol} ${timeframe}".`
          : ""
      } Pairs completed before this one remain stored; rerunning is safe.`,
    );
  }
  completedRequests += 1;
}