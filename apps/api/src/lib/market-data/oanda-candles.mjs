// Historical candles and live quotes from OANDA's v20 REST API, used as the
// price source for CFD markets that Tiingo does not cover (metals, oil,
// indices). This is the platform's own data connection (OANDA_DATA_TOKEN),
// separate from any user's broker connection.
//
// Before showing OANDA prices to users, confirm your agreement with OANDA
// allows it; swapping in another vendor only means replacing this file.

const HOSTS = {
  practice: "https://api-fxpractice.oanda.com",
  live: "https://api-fxtrade.oanda.com",
};

const GRANULARITY = { "15min": "M15", "1h": "H1", "4h": "H4", "1day": "D" };
const TIMEFRAME_MS = { "15min": 15 * 60_000, "1h": 3_600_000, "4h": 4 * 3_600_000, "1day": 86_400_000 };
const MAX_PER_REQUEST = 5_000;
const MAX_PAGES = 10;

export class OandaDataError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "OandaDataError";
    this.status = status;
  }
}

/** Data-connection settings from the environment. */
export function oandaDataConfig(env = process.env) {
  const token = env.OANDA_DATA_TOKEN;
  if (!token) throw new OandaDataError("OANDA_DATA_TOKEN is not configured on the server.");
  const environment = env.OANDA_DATA_ENVIRONMENT === "live" ? "live" : "practice";
  return { token, environment, host: HOSTS[environment], accountId: env.OANDA_DATA_ACCOUNT_ID ?? null };
}

async function oandaGet(config, path, params, fetchImpl) {
  const url = new URL(path, config.host);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetchImpl(url, {
    headers: {
      authorization: `Bearer ${config.token}`,
      // Unix-seconds timestamps avoid parsing OANDA's nanosecond RFC 3339 times.
      "accept-datetime-format": "UNIX",
    },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = typeof body?.errorMessage === "string" ? body.errorMessage.slice(0, 200) : "";
    } catch {
      detail = "";
    }
    throw new OandaDataError(`OANDA request failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`, response.status);
  }
  return response.json();
}

/** One OANDA candle as a stored candle, or null when incomplete or invalid. */
export function parseOandaCandle(row) {
  if (!row || row.complete !== true || !row.mid) return null;
  const timeMs = Number(row.time) * 1000;
  const open = Number(row.mid.o);
  const high = Number(row.mid.h);
  const low = Number(row.mid.l);
  const close = Number(row.mid.c);
  const valid =
    Number.isFinite(timeMs) &&
    [open, high, low, close].every((price) => Number.isFinite(price) && price > 0) &&
    high >= Math.max(open, close, low) &&
    low <= Math.min(open, close, high);
  return valid ? { time: new Date(timeMs).toISOString(), open, high, low, close } : null;
}

/**
 * The most recent `count` completed candles, oldest first. Pages forward from
 * an estimated start because OANDA returns at most 5,000 candles per request.
 *
 * @param {{ instrument: string, timeframe: "15min" | "1h" | "4h" | "1day", count: number,
 *           hoursPerWeek: number, now?: Date, config?: ReturnType<typeof oandaDataConfig>, fetchImpl?: typeof fetch }} options
 */
export async function fetchOandaCandles({ instrument, timeframe, count, hoursPerWeek, now = new Date(), config = oandaDataConfig(), fetchImpl = fetch }) {
  const granularity = GRANULARITY[timeframe];
  if (!granularity) throw new OandaDataError(`OANDA does not support the ${timeframe} timeframe here.`);
  if (!Number.isInteger(count) || count < 1) throw new OandaDataError("The requested candle count must be a positive integer.");

  const durationMs = TIMEFRAME_MS[timeframe];
  const barsPerWeek = timeframe === "1day" ? 5 : Math.max(1, (hoursPerWeek * 3_600_000) / durationMs);
  const calendarDays = Math.ceil((count / barsPerWeek) * 7 * 1.1) + 14;
  let from = new Date(now.getTime() - calendarDays * 86_400_000);
  const collected = new Map();

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await oandaGet(
      config,
      `/v3/instruments/${encodeURIComponent(instrument)}/candles`,
      {
        granularity,
        price: "M",
        from: (from.getTime() / 1000).toFixed(0),
        count: MAX_PER_REQUEST,
        // Daily candles close at midnight UTC, like the Tiingo FX data.
        ...(timeframe === "1day" ? { dailyAlignment: 0, alignmentTimezone: "UTC" } : {}),
      },
      fetchImpl,
    );
    const rows = Array.isArray(body?.candles) ? body.candles : [];
    let latestMs = Number.NEGATIVE_INFINITY;
    for (const row of rows) {
      latestMs = Math.max(latestMs, Number(row.time) * 1000);
      const candle = parseOandaCandle(row);
      if (candle) collected.set(candle.time, candle);
    }
    if (rows.length < MAX_PER_REQUEST || !Number.isFinite(latestMs) || latestMs + durationMs >= now.getTime()) break;
    from = new Date(latestMs + 1000);
  }

  const candles = [...collected.values()].sort((a, b) => a.time.localeCompare(b.time)).slice(-count);
  if (candles.length === 0) throw new OandaDataError(`OANDA returned no completed ${instrument} ${timeframe} candles.`);
  return { candles, skippedInvalidCandleTimes: [] };
}

// The account found from the token, per token and environment, so the lookup
// runs once per server instance rather than before every quote.
const discoveredAccounts = new Map();

/**
 * The account OANDA prices quotes against. OANDA_DATA_ACCOUNT_ID wins when set;
 * otherwise the token's own accounts are listed and the first one is used, so
 * the token alone is enough. Exported for tests.
 */
export async function oandaDataAccountId(config, fetchImpl = fetch) {
  if (config.accountId) return config.accountId;
  const key = `${config.environment}:${config.token}`;
  if (!discoveredAccounts.has(key)) {
    const lookup = oandaGet(config, "/v3/accounts", {}, fetchImpl).then((body) => {
      const id = body?.accounts?.[0]?.id;
      if (typeof id !== "string" || !id) {
        throw new OandaDataError("The OANDA data token has no account to price quotes against. Set OANDA_DATA_ACCOUNT_ID.");
      }
      return id;
    });
    // A failed lookup is not remembered, so the next quote tries again.
    lookup.catch(() => discoveredAccounts.delete(key));
    discoveredAccounts.set(key, lookup);
  }
  return discoveredAccounts.get(key);
}

/** Current bid and ask. OANDA prices per account; see oandaDataAccountId. */
export async function fetchOandaQuote({ instrument, config = oandaDataConfig(), fetchImpl = fetch }) {
  const accountId = await oandaDataAccountId(config, fetchImpl);
  const body = await oandaGet(
    config,
    `/v3/accounts/${encodeURIComponent(accountId)}/pricing`,
    { instruments: instrument },
    fetchImpl,
  );
  const price = body?.prices?.[0];
  const bid = Number(price?.bids?.[0]?.price);
  const ask = Number(price?.asks?.[0]?.price);
  const timeMs = Number(price?.time) * 1000;
  if (!(bid > 0) || !(ask >= bid) || !Number.isFinite(timeMs)) {
    throw new OandaDataError(`OANDA returned an incomplete quote for ${instrument}.`);
  }
  return { bid, ask, quoteTimestamp: new Date(timeMs).toISOString(), tradeable: price.tradeable !== false };
}
