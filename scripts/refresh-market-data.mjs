import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function parseEnvFile(url, targetEnv = process.env) {
  let contents;
  try {
    contents = await readFile(url, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#")) continue;
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    targetEnv[match[1]] ??= value;
  }
}

export async function loadProjectEnv(
  targetEnv = process.env,
  rootUrl = new URL("../", import.meta.url),
) {
  await parseEnvFile(new URL(".env.local", rootUrl), targetEnv);
  await parseEnvFile(new URL(".env", rootUrl), targetEnv);
}

export function isForexMarketOpen(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return (
    // Forex reopens on Sunday at 18:00 New York time. The first hour (18:00-18:59)
    // is treated as a grace period to avoid false-positive stale-candle alerts.
    (weekday === "Sun" && hour >= 19) ||
    ["Mon", "Tue", "Wed", "Thu"].includes(weekday) ||
    (weekday === "Fri" && hour < 17)
  );
}

export async function refreshMarketData({
  apiUrl = process.env.MARKET_DATA_API_URL ?? "http://localhost:3000",
  maxAgeHours = Number(process.env.MARKET_DATA_MAX_CANDLE_AGE_HOURS ?? "3"),
  secret = process.env.MARKET_DATA_INGEST_SECRET,
  symbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
} = {}) {
  const apiBaseUrl = apiUrl.replace(/\/+$/, "");

  if (!secret) {
    throw new Error(
      "Set MARKET_DATA_INGEST_SECRET in .env, .env.local, or the process environment.",
    );
  }
  if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
    throw new Error("MARKET_DATA_MAX_CANDLE_AGE_HOURS must be a positive number.");
  }

  const failures = [];
  for (const symbol of symbols) {
    try {
      const ingestResponse = await fetch(`${apiBaseUrl}/api/market/ingest`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          symbol,
          timeframe: "1h",
          mode: "refresh",
          count: 10,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const ingestResult = await ingestResponse.json();
      if (!ingestResponse.ok) {
        throw new Error(
          ingestResult.error ?? `Ingestion returned HTTP ${ingestResponse.status}.`,
        );
      }

      const params = new URLSearchParams({ symbol, timeframe: "1h" });
      const marketResponse = await fetch(`${apiBaseUrl}/api/market?${params}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      const marketResult = await marketResponse.json();
      if (!marketResponse.ok || typeof marketResult.latestCandleAt !== "string") {
        throw new Error(
          marketResult.error ?? "Latest stored candle timestamp is unavailable.",
        );
      }

      const latestTime = Date.parse(marketResult.latestCandleAt);
      if (!Number.isFinite(latestTime)) {
        throw new Error("Latest stored candle timestamp is invalid.");
      }
      const ageHours = (Date.now() - latestTime) / 3_600_000;
      if (isForexMarketOpen(new Date()) && ageHours > maxAgeHours) {
        throw new Error(
          `Latest stored candle is ${ageHours.toFixed(1)} hours old (maximum ${maxAgeHours}).`,
        );
      }
      console.log(
        `${symbol}: refreshed ${ingestResult.candlesStored} candles; latest stored candle ${marketResult.latestCandleAt} (${ageHours.toFixed(1)} hours old).`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${symbol}: ${message}`);
      console.error(`${symbol}: refresh/freshness check failed: ${message}`);
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `${failures.length} market-data refresh/freshness check(s) failed.`,
    );
  }

  // Automate the forward test: synchronize stops, targets, and open new setups.
  // A failure here must fail the job. A forward test that silently stops
  // recording trades would go unnoticed for weeks.
  let autoResponse;
  try {
    autoResponse = await fetch(`${apiBaseUrl}/api/paper-trades/auto`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Forward test sync could not be reached: ${message}`);
  }
  const autoResult = await autoResponse.json().catch(() => ({}));
  if (!autoResponse.ok) {
    throw new Error(
      `Forward test sync failed with HTTP ${autoResponse.status}: ${autoResult.error ?? "Unknown response"}`,
    );
  }
  console.log(
    `Forward test sync: ${autoResult.settledTrades ?? 0} trade(s) settled, ${autoResult.newTrades ?? 0} new trade(s) opened (${autoResult.openTradesCount ?? 0} currently open, ${autoResult.totalForwardTrades ?? 0} total forward trades recorded).`,
  );
  const notTraded = (autoResult.details ?? []).filter(
    (detail) =>
      detail.action === "STALE_DATA" || detail.action === "INSUFFICIENT_DATA",
  );
  for (const detail of notTraded) {
    console.warn(`Forward test skipped ${detail.symbol}: ${detail.action}.`);
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() ===
    fileURLToPath(import.meta.url).toLowerCase();

if (isMain) {
  await loadProjectEnv();
  await refreshMarketData();
}