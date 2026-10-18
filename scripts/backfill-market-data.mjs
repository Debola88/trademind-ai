import { loadProjectEnv } from "./refresh-market-data.mjs";

await loadProjectEnv();

const apiBaseUrl = (process.env.MARKET_DATA_API_URL ?? "http://localhost:3000")
  .replace(/\/+$/, "");
const secret = process.env.MARKET_DATA_INGEST_SECRET;
const count = Number(process.argv[2] ?? "5000");
const delayMs = Number(process.env.MARKET_DATA_BACKFILL_DELAY_MS ?? "8000");
const symbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
const timeframes = ["15min", "1h", "4h", "1day"];

if (!secret) {
  throw new Error(
    "Set MARKET_DATA_INGEST_SECRET in .env, .env.local, or the process environment before running the backfill.",
  );
}
if (!Number.isInteger(count) || count < 2000 || count > 20000) {
  throw new Error("Choose a candle count between 2000 and 20000.");
}
if (!Number.isInteger(delayMs) || delayMs < 0) {
  throw new Error("MARKET_DATA_BACKFILL_DELAY_MS must be a non-negative integer.");
}

let completedRequests = 0;
for (const symbol of symbols) {
  for (const timeframe of timeframes) {
    if (completedRequests > 0 && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    const response = await fetch(`${apiBaseUrl}/api/market/ingest`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ symbol, timeframe, count, mode: "backfill" }),
      signal: AbortSignal.timeout(300_000),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(
        `Backfill failed for ${symbol} ${timeframe}: ${
          result.error ?? `HTTP ${response.status}`
        }. Previously completed pairs remain stored; rerunning is safe.`,
      );
    }
    console.log(
      `${symbol} ${timeframe}: stored ${result.candlesStored} candles (${result.firstCandleAt} → ${result.lastCandleAt})`,
    );
    completedRequests += 1;
  }
}
