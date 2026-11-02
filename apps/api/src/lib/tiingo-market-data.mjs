export const tiingoResampleFrequency = {
  "15min": "15min",
  "1h": "1hour",
  "4h": "4hour",
  "1day": "1day",
};

/**
 * @typedef {{ time: string, open: number, high: number, low: number, close: number }} TiingoCandle
 * @typedef {"15min" | "1h" | "4h" | "1day"} TiingoTimeframe
 */

const barsPerWeek = {
  "15min": 5 * 24 * 4,
  "1h": 5 * 24,
  "4h": 5 * 6,
  "1day": 5,
};

const timeframeDurationMs = {
  "15min": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1day": 24 * 60 * 60 * 1000,
};

// Upper bound on follow-up requests for one fetch, to protect the API quota.
const MAX_TIINGO_PAGES = 8;
// A range counts as complete once its newest candle is this close to the end
// time; the FX market is closed for about two days every weekend.
const RANGE_COMPLETE_TOLERANCE_MS = 4 * 24 * 60 * 60 * 1000;

/**
 * Requests one page of candles. Error messages include Tiingo's explanation
 * but never the API key.
 */
async function requestTiingoPage({ apiKey, symbol, timeframe, resampleFreq, startDate, endDate }) {
  const url = new URL(
    `https://api.tiingo.com/tiingo/fx/${toTiingoTicker(symbol)}/prices`,
  );
  url.searchParams.set("startDate", startDate.toISOString());
  url.searchParams.set("endDate", endDate.toISOString());
  url.searchParams.set("resampleFreq", resampleFreq);
  url.searchParams.set("format", "json");

  const response = await fetch(url, {
    headers: { authorization: `Token ${apiKey}` },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).replaceAll(apiKey, "[redacted]").trim().slice(0, 200);
    } catch {
      detail = "";
    }
    throw new Error(
      `Tiingo could not fetch ${symbol} ${timeframe} candles (HTTP ${response.status}${detail ? `: ${detail}` : ""}). Verify FX API access, symbol support, and account limits.`,
    );
  }

  const payload = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("Tiingo returned an unexpected FX candle response.");
  }
  return payload;
}

/**
 * @param {string} symbol
 */
export function toTiingoTicker(symbol) {
  return symbol.replace("/", "").toUpperCase();
}

/**
 * @param {unknown} value
 * @returns {{ time: string, candle: TiingoCandle | null }}
 */
export function parseTiingoCandle(value) {
  if (!value || typeof value !== "object") {
    throw new Error("Tiingo returned an invalid candle.");
  }

  const row = /** @type {Record<string, unknown>} */ (value);
  const time = row.date;
  if (typeof time !== "string") {
    throw new Error("Tiingo returned a candle without a date.");
  }
  const timestamp = Date.parse(time);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`Tiingo returned an invalid candle time: ${time}.`);
  }

  const open = Number(row.open);
  const high = Number(row.high);
  const low = Number(row.low);
  const close = Number(row.close);
  const candle = {
    time: new Date(timestamp).toISOString(),
    open,
    high,
    low,
    close,
  };
  const valid =
    [open, high, low, close].every(
      (price) => Number.isFinite(price) && price > 0,
    ) &&
    high >= Math.max(open, close, low) &&
    low <= Math.min(open, close, high);

  return { time: candle.time, candle: valid ? candle : null };
}

/**
 * @param {unknown} value
 * @returns {{ bid: number, ask: number, quoteTimestamp: string }}
 */
export function parseTiingoFxQuote(value) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") {
    throw new Error("Tiingo returned an invalid FX quote.");
  }

  const quote = /** @type {Record<string, unknown>} */ (row);
  const bid = Number(quote.bidPrice);
  const ask = Number(quote.askPrice);
  const timestamp = quote.quoteTimestamp;
  if (
    !Number.isFinite(bid) ||
    bid <= 0 ||
    !Number.isFinite(ask) ||
    ask < bid ||
    typeof timestamp !== "string" ||
    !Number.isFinite(Date.parse(timestamp))
  ) {
    throw new Error("Tiingo returned an incomplete or invalid FX quote.");
  }

  return {
    bid,
    ask,
    quoteTimestamp: new Date(timestamp).toISOString(),
  };
}

/**
 * @param {{ apiKey: string, symbol: string }} options
 * @returns {Promise<{ bid: number, ask: number, quoteTimestamp: string }>}
 */
export async function fetchTiingoFxQuote({ apiKey, symbol }) {
  if (!apiKey) {
    throw new Error("TIINGO_API_KEY is not configured on the server.");
  }

  const url = new URL(
    `https://api.tiingo.com/tiingo/fx/${toTiingoTicker(symbol)}/top`,
  );
  const response = await fetch(url, {
    headers: { authorization: `Token ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(
      `Tiingo could not fetch the current ${symbol} FX quote (HTTP ${response.status}). Verify FX quote access and account limits.`,
    );
  }

  return parseTiingoFxQuote(await response.json());
}

/**
 * @param {{
 *   apiKey: string,
 *   symbol: string,
 *   timeframe: TiingoTimeframe,
 *   count: number,
 *   now?: Date | string,
 * }} options
 * @returns {Promise<{ candles: TiingoCandle[], skippedInvalidCandleTimes: string[] }>}
 */
export async function fetchTiingoCandles({
  apiKey,
  symbol,
  timeframe,
  count,
  now = new Date(),
}) {
  const resampleFreq = tiingoResampleFrequency[timeframe];
  if (!resampleFreq || !barsPerWeek[timeframe]) {
    throw new Error(`Tiingo does not support the ${timeframe} timeframe.`);
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("The requested Tiingo candle count must be a positive integer.");
  }

  const endDate = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(endDate.getTime())) {
    throw new Error("The Tiingo request end time is invalid.");
  }
  // Pad the window by 10% plus two weeks: holidays and thin overnight hours
  // mean fewer bars than a full trading week. Extra bars are trimmed below.
  const calendarDays = Math.ceil((count / barsPerWeek[timeframe]) * 7 * 1.1) + 14;
  const startDate = new Date(endDate.getTime() - calendarDays * 86_400_000);
  const durationMs = timeframeDurationMs[timeframe];
  const skippedTimes = new Set();
  const collected = new Map();

  // Tiingo caps the rows in one response and drops the most recent end of a
  // long range. Keep requesting from the last candle received until the range
  // reaches the present (allowing for the weekend close) or stops advancing.
  let pageStart = startDate;
  for (let page = 0; page < MAX_TIINGO_PAGES; page += 1) {
    const payload = await requestTiingoPage({
      apiKey,
      symbol,
      timeframe,
      resampleFreq,
      startDate: pageStart,
      endDate,
    });
    let latestMs = Number.NEGATIVE_INFINITY;
    for (const row of payload) {
      const parsed = parseTiingoCandle(row);
      latestMs = Math.max(latestMs, Date.parse(parsed.time));
      if (parsed.candle) {
        collected.set(parsed.time, parsed.candle);
      } else {
        skippedTimes.add(parsed.time);
      }
    }
    if (
      !Number.isFinite(latestMs) ||
      latestMs < pageStart.getTime() ||
      endDate.getTime() - latestMs <= RANGE_COMPLETE_TOLERANCE_MS
    ) {
      break;
    }
    pageStart = new Date(latestMs + durationMs);
  }

  const candles = [...collected.values()]
    .sort((left, right) => left.time.localeCompare(right.time))
    .slice(-count);
  if (candles.length === 0) {
    throw new Error(`Tiingo returned no valid ${symbol} ${timeframe} candles.`);
  }

  return {
    candles,
    skippedInvalidCandleTimes: [...skippedTimes].sort(),
  };
}
