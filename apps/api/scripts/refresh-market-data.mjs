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
  for (const line of contents.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;

    let value = match[2];
    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      const closingQuote = value.indexOf(quote, 1);
      if (closingQuote < 0 || value.slice(closingQuote + 1).trim().replace(/^#.*$/, "") !== "") {
        throw new Error(`Invalid value for ${match[1]} in ${url.pathname}.`);
      }
      value = value.slice(1, closingQuote);
      if (quote === '"') {
        value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\"/g, '"');
      }
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }

    targetEnv[match[1]] ??= value;
  }
}

export async function loadProjectEnv(
  targetEnv = process.env,
  rootUrl = new URL("../../../", import.meta.url),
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

export const TIINGO_MAX_REQUESTS_PER_HOUR = 50;
export const TIINGO_MAX_REQUESTS_PER_DAY = 1_000;
const DEFAULT_DAILY_API_CALL_BUDGET = 800;

const timeframeBySchedule = {
  "3,13,23,33,43,53 * * * *": {
    timeframes: ["15min"],
    runsPerDay: 144,
    runsInPeakHour: 6,
  },
  "7 * * * *": { timeframes: ["1h"], runsPerDay: 24, runsInPeakHour: 1 },
  "12 */4 * * *": { timeframes: ["4h"], runsPerDay: 6, runsInPeakHour: 1 },
  "27 0 * * *": { timeframes: ["1day"], runsPerDay: 1, runsInPeakHour: 1 },
  "manual-15min": {
    timeframes: ["15min"],
    runsPerDay: 0,
    runsInPeakHour: 0,
  },
  "manual-1h": {
    timeframes: ["1h"],
    runsPerDay: 0,
    runsInPeakHour: 0,
  },
  "manual-4h": {
    timeframes: ["4h"],
    runsPerDay: 0,
    runsInPeakHour: 0,
  },
  "manual-1day": {
    timeframes: ["1day"],
    runsPerDay: 0,
    runsInPeakHour: 0,
  },
};

export function getTimeframesForSchedule(schedule = "") {
  if (!schedule) return [];
  const selected = timeframeBySchedule[schedule];
  if (!selected) {
    throw new Error(`Unrecognized MARKET_DATA_SCHEDULE: ${schedule}`);
  }
  return [...selected.timeframes];
}

export function getScheduledDailyApiCallUpperBound(symbolCount = 4) {
  return Object.values(timeframeBySchedule).reduce(
    (total, { timeframes, runsPerDay }) =>
      total + symbolCount * timeframes.length * runsPerDay,
    0,
  );
}

export function getScheduledHourlyApiCallUpperBound(symbolCount = 4) {
  return Object.values(timeframeBySchedule).reduce(
    (total, { timeframes, runsInPeakHour }) =>
      total + symbolCount * timeframes.length * runsInPeakHour,
    0,
  );
}

export async function refreshMarketData({
  apiUrl = process.env.MARKET_DATA_API_URL ?? "http://localhost:3000",
  maxAgeHours = Number(process.env.MARKET_DATA_MAX_CANDLE_AGE_HOURS ?? "3"),
  hourlyApiCallBudget = Number(process.env.TIINGO_HOURLY_API_CALL_BUDGET ?? "50"),
  dailyApiCallBudget = Number(
    process.env.MARKET_DATA_DAILY_API_CALL_BUDGET ??
      String(DEFAULT_DAILY_API_CALL_BUDGET),
  ),
  requestDelayMs = Number(process.env.MARKET_DATA_REFRESH_REQUEST_DELAY_MS ?? "8000"),
  secret = process.env.MARKET_DATA_INGEST_SECRET,
  symbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"],
  schedule = process.env.MARKET_DATA_SCHEDULE ?? "",
  forceRefresh = process.env.MARKET_DATA_FORCE_REFRESH === "true",
  now = new Date(),
} = {}) {
  const apiBaseUrl = apiUrl.replace(/\/+$/, "");
  const allTimeframeConfigs = [
    { timeframe: "15min", maxAgeHours: 1 },
    { timeframe: "1h", maxAgeHours },
    { timeframe: "4h", maxAgeHours: 10 },
    { timeframe: "1day", maxAgeHours: 40 },
  ];
  const selectedTimeframes = getTimeframesForSchedule(schedule).map((timeframe) =>
    allTimeframeConfigs.find((item) => item.timeframe === timeframe),
  );

  if (!secret) {
    throw new Error(
      "Set MARKET_DATA_INGEST_SECRET in .env, .env.local, or the process environment.",
    );
  }
  if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
    throw new Error("MARKET_DATA_MAX_CANDLE_AGE_HOURS must be a positive number.");
  }
  if (
    !Number.isInteger(hourlyApiCallBudget) ||
    hourlyApiCallBudget <= 0 ||
    hourlyApiCallBudget > TIINGO_MAX_REQUESTS_PER_HOUR
  ) {
    throw new Error(
      `TIINGO_HOURLY_API_CALL_BUDGET must be a positive integer no greater than ${TIINGO_MAX_REQUESTS_PER_HOUR}.`,
    );
  }
  if (
    !Number.isInteger(dailyApiCallBudget) ||
    dailyApiCallBudget <= 0 ||
    dailyApiCallBudget > TIINGO_MAX_REQUESTS_PER_DAY
  ) {
    throw new Error(
      `MARKET_DATA_DAILY_API_CALL_BUDGET must be a positive integer no greater than ${TIINGO_MAX_REQUESTS_PER_DAY}.`,
    );
  }
  const scheduledDailyApiCallUpperBound = getScheduledDailyApiCallUpperBound(symbols.length);
  const scheduledHourlyApiCallUpperBound =
    getScheduledHourlyApiCallUpperBound(symbols.length);
  if (scheduledHourlyApiCallUpperBound > hourlyApiCallBudget) {
    throw new Error(
      `The configured refresh schedule could make up to ${scheduledHourlyApiCallUpperBound} Tiingo requests per hour, exceeding the hourly budget of ${hourlyApiCallBudget}.`,
    );
  }
  if (scheduledDailyApiCallUpperBound > dailyApiCallBudget) {
    throw new Error(
      `The configured refresh schedule could make up to ${scheduledDailyApiCallUpperBound} Tiingo requests per day, exceeding the daily budget of ${dailyApiCallBudget}.`,
    );
  }
  if (!Number.isInteger(requestDelayMs) || requestDelayMs < 0) {
    throw new Error(
      "MARKET_DATA_REFRESH_REQUEST_DELAY_MS must be a non-negative integer.",
    );
  }
  if (selectedTimeframes.some((item) => !item || !Number.isFinite(item.maxAgeHours) || item.maxAgeHours <= 0)) {
    throw new Error("Every market timeframe must have a positive freshness threshold.");
  }

  const failures = [];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let ingestionRequests = 0;
  const checkedAt = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(checkedAt.getTime())) {
    throw new Error("The refresh timestamp is invalid.");
  }
  const marketOpen = isForexMarketOpen(checkedAt);
  const isManualRefresh = schedule.startsWith("manual-");
  const shouldIngest =
    selectedTimeframes.length > 0 && (marketOpen || forceRefresh || isManualRefresh);

  console.log(
    `Market refresh schedule: ${schedule || "manual maintenance"}. ` +
      `Selected timeframes: ${selectedTimeframes.map((item) => item.timeframe).join(", ") || "none"}. ` +
    `Scheduled Tiingo request upper bound: ${scheduledHourlyApiCallUpperBound}/${hourlyApiCallBudget} per hour; ` +
    `${scheduledDailyApiCallUpperBound}/${dailyApiCallBudget} per day.`,
  );

  if (!shouldIngest) {
    console.log(
      selectedTimeframes.length === 0
        ? "No timeframe is scheduled for this run; skipping ingestion to preserve the provider-call budget."
        : "Forex market is closed; skipping Tiingo ingestion to save API requests.",
    );
  } else {
    // The hourly and daily schedules each make one provider request per symbol.
    for (const symbol of symbols) {
      for (const { timeframe, maxAgeHours: timeframeMaxAgeHours } of selectedTimeframes) {
        if (ingestionRequests > 0 && requestDelayMs > 0) {
          await sleep(requestDelayMs);
        }
        ingestionRequests += 1;

        try {
          const ingestResponse = await fetch(`${apiBaseUrl}/api/market/ingest`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${secret}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              symbol,
              timeframe,
              mode: "refresh",
              count: 10,
            }),
            signal: AbortSignal.timeout(45_000),
          });
          const ingestResult = await ingestResponse.json().catch(() => ({}));
          if (!ingestResponse.ok) {
            throw new Error(
              ingestResult.error ?? `Ingestion returned HTTP ${ingestResponse.status}.`,
            );
          }

         const params = new URLSearchParams({ symbol, timeframe });
          const marketResponse = await fetch(
            `${apiBaseUrl}/api/market?${params}`,
            {
              headers: {
                authorization: `Bearer ${secret}`,
              },
              cache: "no-store",
              signal: AbortSignal.timeout(20_000),
            },
          );
          const marketResult = await marketResponse.json().catch(() => ({}));
          if (!marketResponse.ok || typeof marketResult.latestCandleAt !== "string") {
            throw new Error(
              marketResult.error ?? "Latest stored candle timestamp is unavailable.",
            );
          }

          const latestTime = Date.parse(marketResult.latestCandleAt);
          if (!Number.isFinite(latestTime)) {
            throw new Error("Latest stored candle timestamp is invalid.");
          }
          if (latestTime > checkedAt.getTime()) {
            throw new Error("Latest stored candle timestamp is in the future.");
          }
          const ageHours = (checkedAt.getTime() - latestTime) / 3_600_000;
          if (marketOpen && ageHours > timeframeMaxAgeHours) {
            throw new Error(
              `Latest stored candle is ${ageHours.toFixed(1)} hours old (maximum ${timeframeMaxAgeHours}).`,
            );
          }

          console.log(
            `${symbol} ${timeframe}: refreshed ${ingestResult.candlesStored ?? 0} candle(s); ` +
              `deleted ${ingestResult.oldCandlesDeleted ?? 0} old candle(s); ` +
              `retained at most ${ingestResult.retentionLimit ?? "configured"}; ` +
              `latest candle ${marketResult.latestCandleAt} (${ageHours.toFixed(1)} hours old).`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push(`${symbol} ${timeframe}: ${message}`);
          console.error(`${symbol} ${timeframe}: refresh/freshness check failed: ${message}`);
        }
      }
    }
  }

  // Automate the forward test after trying all market-data refreshes. A failure
  // in an optional chart timeframe should not skip the hourly paper-trade sync.
  let autoSyncError = null;
  const shouldSyncForwardTest = schedule === "7 * * * *";
  if (shouldSyncForwardTest) {
    try {
      const autoResponse = await fetch(`${apiBaseUrl}/api/paper-trades/auto`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        signal: AbortSignal.timeout(60_000),
      });
      const autoResult = await autoResponse.json().catch(() => ({}));
      if (!autoResponse.ok) {
        throw new Error(
          `Forward test sync failed with HTTP ${autoResponse.status}: ${autoResult.error ?? "Unknown response"}`,
        );
      }
      console.log(
        `Forward test sync: ${autoResult.settledTrades ?? 0} paper trade(s) settled, ${autoResult.resolvedSignals ?? 0} signal outcome(s) resolved, ${autoResult.newTrades ?? 0} new trade(s) opened (${autoResult.openTradesCount ?? 0} currently open, ${autoResult.totalForwardTrades ?? 0} total forward trades recorded).`,
      );
      const notTraded = (autoResult.details ?? []).filter(
        (detail) =>
          detail.action === "STALE_DATA" || detail.action === "INSUFFICIENT_DATA",
      );
      for (const detail of notTraded) {
        console.warn(`Forward test skipped ${detail.symbol}: ${detail.action}.`);
      }
    } catch (error) {
      autoSyncError = error instanceof Error ? error.message : String(error);
      console.error(autoSyncError);
    }
  }

  if (failures.length > 0 || autoSyncError) {
    const issues = [...failures];
    if (autoSyncError) issues.push(autoSyncError);
    throw new Error(`${issues.length} market refresh/forward sync issue(s): ${issues.join(" | ")}`);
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