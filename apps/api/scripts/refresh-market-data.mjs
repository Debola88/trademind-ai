import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getInstrument, INSTRUMENT_SYMBOLS } from "../../../packages/shared/src/instruments/registry.mjs";
import { currentSession, isMarketOpen, openMinutesBetween } from "../../../packages/shared/src/instruments/trading-hours.mjs";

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

// The repository root, as a folder URL. Built from a path rather than
// new URL("../../../", import.meta.url), which bundlers try to include as a
// file when a server route imports this module.
const repositoryRootUrl = () => pathToFileURL(`${path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")}${path.sep}`);

export async function loadProjectEnv(
  targetEnv = process.env,
  rootUrl = repositoryRootUrl(),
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

/**
 * Markets to refresh: MARKET_DATA_SYMBOLS (comma-separated registry symbols)
 * or every market in the registry. Each Tiingo market adds requests against
 * the Tiingo budget below; OANDA markets do not count towards it.
 */
export function refreshSymbols(value = process.env.MARKET_DATA_SYMBOLS) {
  // The signal-only bond markets (US10Y, DE10Y) can be listed here by name, but are not in the default list:
  // OANDA's bond prices stopped updating on 2026-12-04, and a frozen feed would fail every freshness check.
  if (!value || !value.trim()) return [...INSTRUMENT_SYMBOLS];
  const symbols = [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
  const unknown = symbols.filter((symbol) => !getInstrument(symbol));
  if (unknown.length > 0) throw new Error(`MARKET_DATA_SYMBOLS lists unknown markets: ${unknown.join(", ")}.`);
  return symbols;
}

const usesTiingo = (symbol) => getInstrument(symbol)?.dataSource.startsWith("tiingo") ?? true;

/**
 * The timeframes fetched for a market. Crypto and US stocks come from Tiingo
 * without 15-minute candles, which keeps every market inside the free plan's
 * 50 requests an hour.
 */
export function timeframesForSymbol(symbol, timeframes = ["15min", "1h", "4h", "1day"]) {
  const source = getInstrument(symbol)?.dataSource;
  return source === "tiingo-crypto" || source === "tiingo-iex" ? timeframes.filter((timeframe) => timeframe !== "15min") : [...timeframes];
}

export const TIINGO_MAX_REQUESTS_PER_HOUR = 50;

/**
 * Hours between two moments that fall on a weekday (UTC), skipping Saturdays and
 * Sundays. A daily candle is not late because of a weekend, so its age is judged in
 * these hours.
 */
export function weekdayHoursBetween(from, to) {
  const start = from.getTime();
  const end = to.getTime();
  if (!(end > start)) return 0;
  let total = 0;
  for (let cursor = start; cursor < end; ) {
    const next = Math.min(end, Date.UTC(new Date(cursor).getUTCFullYear(), new Date(cursor).getUTCMonth(), new Date(cursor).getUTCDate() + 1));
    const day = new Date(cursor).getUTCDay();
    if (day !== 0 && day !== 6) total += next - cursor;
    cursor = next;
  }
  return total / 3_600_000;
}

/**
 * Candles each routine refresh asks for: the last day of 15-minute candles,
 * two days of hourly, five of 4-hour and ten daily. Still one provider request
 * per market, and any run that was missed is filled in by the next one.
 */
/**
 * Temporary provider failures (OANDA answers 504 now and then) are retried
 * after these pauses. The whole run gets at most RETRY_BUDGET retries, so an
 * outage cannot push it past the workflow's time limit.
 */
export const RETRY_DELAYS_MS = Object.freeze([3_000, 8_000]);
export const RETRY_BUDGET = 10;
/** No retry starts after this long into the run (the workflow allows 10 minutes). */
export const RETRY_WINDOW_MS = 4 * 60_000;
const RETRYABLE = /HTTP 5\d\d|timed? ?out|timeout|aborted|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i;
/**
 * After a market has been closed at least this long (overnight, weekend), its
 * first candles are thin, so freshness is not judged for the first WARM_UP minutes.
 */
const LONG_CLOSE_MINUTES = 180;
const WARM_UP_MINUTES = 120;

/** An error for a failed reply; 5xx replies are temporary and may be retried. */
function httpError(message, status) {
  const error = new Error(message);
  error.temporary = status >= 500;
  return error;
}

/** Candles the freshness check reads per market and timeframe (the latest closed one is always among the newest two). */
export const FRESHNESS_CANDLES = 5;
export const REFRESH_CANDLES = Object.freeze({ "15min": 96, "1h": 48, "4h": 30, "1day": 10 });
export const TIINGO_MAX_REQUESTS_PER_DAY = 1_000;
const DEFAULT_DAILY_API_CALL_BUDGET = 800;

const timeframeBySchedule = {
  // Just after each 15-minute candle closes.
  "3,18,33,48 * * * *": {
    timeframes: ["15min"],
    runsPerDay: 96,
    runsInPeakHour: 4,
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

// Upper bounds on scheduled provider requests, for a number of FX markets or a
// list of markets (whose own timeframes are counted).
function scheduledCalls(symbols, field) {
  const list = typeof symbols === "number" ? Array.from({ length: symbols }, () => "EUR/USD") : symbols;
  return Object.values(timeframeBySchedule).reduce(
    (total, schedule) =>
      total + list.reduce((sum, symbol) => sum + timeframesForSymbol(symbol, schedule.timeframes).length, 0) * schedule[field],
    0,
  );
}

export function getScheduledDailyApiCallUpperBound(symbols = 4) {
  return scheduledCalls(symbols, "runsPerDay");
}

export function getScheduledHourlyApiCallUpperBound(symbols = 4) {
  return scheduledCalls(symbols, "runsInPeakHour");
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
  symbols = refreshSymbols(),
  schedule = process.env.MARKET_DATA_SCHEDULE ?? "",
  forceRefresh = process.env.MARKET_DATA_FORCE_REFRESH === "true",
  now = new Date(),
  retryDelaysMs = RETRY_DELAYS_MS,
  retryBudget = RETRY_BUDGET,
  retryWindowMs = RETRY_WINDOW_MS,
} = {}) {
  // Retries stop when either the count or the time window runs out: a request
  // that times out takes 45 s, so the count alone could outlast the workflow.
  let retriesLeft = retryBudget;
  const retryUntil = Date.now() + retryWindowMs;
  /** Runs `attempt`, retrying temporary failures (when `allowed`) within the run's budget. */
  async function withRetry(label, allowed, attempt) {
    for (let tries = 0; ; tries += 1) {
      try {
        return await attempt();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const delay = retryDelaysMs[tries];
        // Temporary: a 5xx reply (marked by `httpError`) or a timeout / dropped connection.
        const temporary = (error && typeof error === "object" && error.temporary === true) || RETRYABLE.test(message);
        if (!allowed || delay === undefined || retriesLeft <= 0 || Date.now() + delay >= retryUntil || !temporary) throw error;
        retriesLeft -= 1;
        console.warn(`${label}: ${message} Retrying in ${Math.round(delay / 1000)}s.`);
        if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  const apiBaseUrl = apiUrl.replace(/\/+$/, "");
  const allTimeframeConfigs = [
    { timeframe: "15min", maxAgeHours: 1 },
    { timeframe: "1h", maxAgeHours },
    { timeframe: "4h", maxAgeHours: 10 },
    // Judged in weekday hours (see weekdayHoursBetween): allows one closed weekday (a holiday) but not two missed days.
    { timeframe: "1day", maxAgeHours: 52 },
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
  const tiingoSymbols = symbols.filter(usesTiingo);
  const scheduledDailyApiCallUpperBound = getScheduledDailyApiCallUpperBound(tiingoSymbols);
  const scheduledHourlyApiCallUpperBound =
    getScheduledHourlyApiCallUpperBound(tiingoSymbols);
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
  // FX keeps its Sunday-evening grace hour; other markets use their own hours
  // (crypto never closes).
  const symbolIsOpen = (symbol) => {
    const instrument = getInstrument(symbol);
    return !instrument || instrument.assetClass === "fx" ? marketOpen : isMarketOpen(instrument, checkedAt);
  };
  const isManualRefresh = schedule.startsWith("manual-");
  // The daily candle of the day that just ended is final whether or not the market is open right now, so the
  // daily run refreshes every market (it used to skip markets closed at 00:27 UTC: UK100, GER40, Brent, US stocks).
  const refreshesDaily = selectedTimeframes.some((item) => item.timeframe === "1day");
  const shouldIngest =
    selectedTimeframes.length > 0 && (symbols.some(symbolIsOpen) || forceRefresh || isManualRefresh || refreshesDaily);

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
        : "Every market is closed; skipping ingestion to save API requests.",
    );
  } else {
    // The hourly and daily schedules each make one provider request per symbol.
    for (const symbol of symbols) {
      const symbolOpen = symbolIsOpen(symbol);
      if (!symbolOpen && !forceRefresh && !isManualRefresh && !refreshesDaily) {
        console.log(`${symbol}: market closed; skipping.`);
        continue;
      }
      const symbolTimeframes = timeframesForSymbol(symbol);
      for (const { timeframe, maxAgeHours: timeframeMaxAgeHours } of selectedTimeframes) {
        if (!symbolTimeframes.includes(timeframe)) continue;
        // A closed market only has its daily candle brought up to date (the intraday ones would just repeat).
        if (!symbolOpen && !forceRefresh && !isManualRefresh && timeframe !== "1day") continue;
        // The delay spaces out Tiingo requests; OANDA has no matching limit.
        if (usesTiingo(symbol) && ingestionRequests > 0 && requestDelayMs > 0) {
          await sleep(requestDelayMs);
        }
        if (usesTiingo(symbol)) ingestionRequests += 1;

        try {
          // Provider retries are for OANDA only: a Tiingo retry would spend the
          // limited Tiingo request budget and break its required spacing.
          const ingestResult = await withRetry(`${symbol} ${timeframe}`, !usesTiingo(symbol), async () => {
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
                count: REFRESH_CANDLES[timeframe],
              }),
              signal: AbortSignal.timeout(45_000),
            });
            const result = await ingestResponse.json().catch(() => ({}));
            if (!ingestResponse.ok) {
              throw httpError(result.error ?? `Ingestion returned HTTP ${ingestResponse.status}.`, ingestResponse.status);
            }
            return result;
          });

          // Reading the stored candles costs no provider request, so it may be retried for every market.
          const marketResult = await withRetry(`${symbol} ${timeframe} freshness`, true, async () => {
            // Only the newest few candles: the freshness check needs the latest closed one, not 500 rows.
            const params = new URLSearchParams({ symbol, timeframe, limit: String(FRESHNESS_CANDLES) });
            const marketResponse = await fetch(`${apiBaseUrl}/api/market?${params}`, {
              headers: { authorization: `Bearer ${secret}` },
              cache: "no-store",
              signal: AbortSignal.timeout(20_000),
            });
            const result = await marketResponse.json().catch(() => ({}));
            if (!marketResponse.ok || typeof result.latestCandleAt !== "string") {
              throw httpError(
                result.error ?? (marketResponse.ok ? "Latest stored candle timestamp is unavailable." : `Market data returned HTTP ${marketResponse.status}.`),
                marketResponse.status,
              );
            }
            return result;
          });

          const latestTime = Date.parse(marketResult.latestCandleAt);
          if (!Number.isFinite(latestTime)) {
            throw new Error("Latest stored candle timestamp is invalid.");
          }
          if (latestTime > checkedAt.getTime()) {
            throw new Error("Latest stored candle timestamp is in the future.");
          }
          const ageHours = (checkedAt.getTime() - latestTime) / 3_600_000;
          // Intraday candles: judge staleness by the hours the market was actually
          // open since the latest candle, so nights, weekends and daily breaks do
          // not count (US stocks overnight, for example). Daily candles keep the
          // clock-time limit, which already allows for one closed night; in open
          // hours a missing daily candle on a stock would go unnoticed for days.
          const instrument = getInstrument(symbol);
          const intraday = timeframe !== "1day" && Boolean(instrument?.tradingHours);
          const daily = timeframe === "1day";
          const openAgeHours = intraday ? openMinutesBetween(instrument, new Date(latestTime), checkedAt) / 60 : daily ? weekdayHoursBetween(new Date(latestTime), checkedAt) : ageHours;
          const session = intraday ? currentSession(instrument, checkedAt) : null;
          const warmingUp = session !== null && session.closedBefore >= LONG_CLOSE_MINUTES && session.openFor < WARM_UP_MINUTES;
          if (symbolOpen && warmingUp && openAgeHours > timeframeMaxAgeHours) {
            console.log(`${symbol} ${timeframe}: the market opened ${session.openFor} minutes ago; freshness is checked once trading has settled.`);
          }
          // Daily candles are checked whether or not the market is open this minute (a closed market can still be stale).
          if ((symbolOpen || daily) && !warmingUp && openAgeHours > timeframeMaxAgeHours) {
            // Say how much of the gap was trading time when it differs from the clock time.
            throw new Error(
              daily && Math.abs(openAgeHours - ageHours) >= 0.1
                ? `Latest stored candle is ${ageHours.toFixed(1)} hours old, ${openAgeHours.toFixed(1)} of them on weekdays (maximum ${timeframeMaxAgeHours} weekday hours).`
                : Math.abs(openAgeHours - ageHours) >= 0.1
                ? `Latest stored candle is ${ageHours.toFixed(1)} hours old, ${openAgeHours.toFixed(1)} of them while the market was open (maximum ${timeframeMaxAgeHours} open hours).`
                : `Latest stored candle is ${ageHours.toFixed(1)} hours old (maximum ${timeframeMaxAgeHours}).`,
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

  // Run users' own strategies on the candles just stored. Every scheduled run
  // triggers it: the runner only acts on candles that have just closed and is
  // safe to call repeatedly.
  let strategyRunError = null;
  if (shouldIngest && process.env.STRATEGY_RUNNER_DISABLED !== "true") {
    try {
      const runResponse = await fetch(`${apiBaseUrl}/api/jobs/run-strategies`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "x-job-trigger": "market-refresh" },
        signal: AbortSignal.timeout(60_000),
      });
      const runResult = await runResponse.json().catch(() => ({}));
      if (!runResponse.ok && runResult.status !== "skipped") {
        throw new Error(`Strategy runner failed with HTTP ${runResponse.status}: ${runResult.error ?? "Unknown response"}`);
      }
      const done = runResult.summary ?? {};
      console.log(
        runResult.status === "skipped"
          ? "Strategy runner skipped: already running."
          : `Strategy runner: ${done.deployments ?? 0} running strateg(ies), ${done.signals ?? 0} new signal(s), ` +
              `${done.tradesOpened ?? 0} paper trade(s) opened, ${done.tradesClosed ?? 0} closed.`,
      );
    } catch (error) {
      strategyRunError = error instanceof Error ? error.message : String(error);
      console.error(strategyRunError);
    }
  }

  // Broker orders: record positions closed at the broker, expire stale approvals.
  // The admin console's daily snapshot and reminders do their work once a day.
  for (const job of ["reconcile-orders", "seal-track-record", "expire-approvals", "daily-admin", "cleanup-metaapi-accounts"]) {
    try {
      const response = await fetch(`${apiBaseUrl}/api/jobs/${job}`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "x-job-trigger": "market-refresh" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok && response.status !== 200) console.warn(`${job} answered HTTP ${response.status}.`);
    } catch (error) {
      console.warn(`${job} was skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Send any queued email (signal alerts, closed trades, broadcasts). Failures
  // here are logged but never fail the market refresh.
  if (process.env.EMAIL_SENDER_DISABLED !== "true") {
    try {
      const emailResponse = await fetch(`${apiBaseUrl}/api/jobs/send-emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "x-job-trigger": "market-refresh" },
        signal: AbortSignal.timeout(60_000),
      });
      const emailResult = await emailResponse.json().catch(() => ({}));
      const sent = emailResult.summary ?? {};
      console.log(`Email: ${sent.sent ?? 0} sent, ${sent.retried ?? 0} to retry, ${sent.failed ?? 0} failed.`);
    } catch (error) {
      console.warn(`Email sending was skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Retry Telegram alerts that could not be sent at once (most go out immediately).
  try {
    const telegramResponse = await fetch(`${apiBaseUrl}/api/jobs/send-telegram`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "x-job-trigger": "market-refresh" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!telegramResponse.ok && telegramResponse.status !== 404) console.warn(`Telegram retries returned ${telegramResponse.status}.`);
  } catch (error) {
    console.warn(`Telegram retries were skipped: ${error instanceof Error ? error.message : String(error)}`);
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

  if (failures.length > 0 || autoSyncError || strategyRunError) {
    const issues = [...failures];
    if (autoSyncError) issues.push(autoSyncError);
    if (strategyRunError) issues.push(strategyRunError);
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