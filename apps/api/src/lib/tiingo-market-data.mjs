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

/**
 * Tiingo serves three markets through different endpoints:
 *   fx      /tiingo/fx/<ticker>/prices            FX pairs, around the clock on weekdays
 *   crypto  /tiingo/crypto/prices?tickers=<t>     24/7, rows nested under priceData
 *   iex     /iex/<ticker>/prices (intraday)       US stocks, regular hours only
 *           /tiingo/daily/<ticker>/prices (daily) split-adjusted end-of-day prices
 * @typedef {"fx" | "crypto" | "iex"} TiingoMarket
 */

/** Typical bars in one week, used to size the requested date range. */
const BARS_PER_WEEK = {
  fx: { "15min": 5 * 24 * 4, "1h": 5 * 24, "4h": 5 * 6, "1day": 5 },
  crypto: { "15min": 7 * 24 * 4, "1h": 7 * 24, "4h": 7 * 6, "1day": 7 },
  iex: { "15min": 5 * 26, "1h": 5 * 7, "4h": 5 * 2, "1day": 5 },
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
function tiingoPricesUrl({ market, symbol, timeframe, resampleFreq, startDate, endDate }) {
  // FX tickers keep the upper case the FX endpoint has always been sent.
  const ticker = market === "fx" ? toTiingoTicker(symbol) : toTiingoTicker(symbol).toLowerCase();
  let url;
  if (market === "crypto") {
    url = new URL("https://api.tiingo.com/tiingo/crypto/prices");
    url.searchParams.set("tickers", ticker);
  } else if (market === "iex" && timeframe === "1day") {
    url = new URL(`https://api.tiingo.com/tiingo/daily/${ticker}/prices`);
  } else if (market === "iex") {
    url = new URL(`https://api.tiingo.com/iex/${ticker}/prices`);
    url.searchParams.set("columns", "open,high,low,close");
  } else {
    url = new URL(`https://api.tiingo.com/tiingo/fx/${ticker}/prices`);
  }
  // Both stock endpoints (end-of-day and IEX intraday) take calendar dates
  // only; a full timestamp is refused with HTTP 400. Paging removes the
  // candles a date-only start repeats.
  const asDate = market === "iex";
  url.searchParams.set("startDate", asDate ? startDate.toISOString().slice(0, 10) : startDate.toISOString());
  url.searchParams.set("endDate", asDate ? endDate.toISOString().slice(0, 10) : endDate.toISOString());
  if (!(market === "iex" && timeframe === "1day")) url.searchParams.set("resampleFreq", resampleFreq);
  url.searchParams.set("format", "json");
  return url;
}

/** Rows of OHLC candles from any of the three response shapes. */
function tiingoRows(market, timeframe, payload) {
  if (market === "crypto") {
    const first = Array.isArray(payload) ? payload[0] : null;
    return Array.isArray(first?.priceData) ? first.priceData : Array.isArray(payload) && payload.length === 0 ? [] : null;
  }
  if (!Array.isArray(payload)) return null;
  if (market === "iex" && timeframe === "1day") {
    // Split- and dividend-adjusted prices, so history lines up across splits.
    return payload.map((row) => ({ date: row.date, open: row.adjOpen, high: row.adjHigh, low: row.adjLow, close: row.adjClose }));
  }
  return payload;
}

async function requestTiingoPage({ apiKey, symbol, timeframe, resampleFreq, startDate, endDate, market = "fx" }) {
  const url = tiingoPricesUrl({ market, symbol, timeframe, resampleFreq, startDate, endDate });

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
      `Tiingo could not fetch ${symbol} ${timeframe} candles (HTTP ${response.status}${detail ? `: ${detail}` : ""}). Verify ${market.toUpperCase()} API access, symbol support, and account limits.`,
    );
  }

  const rows = tiingoRows(market, timeframe, await response.json());
  if (!rows) {
    throw new Error(`Tiingo returned an unexpected ${market} candle response.`);
  }
  return rows;
}

/**
 * @param {string} symbol
 */
export function toTiingoTicker(symbol) {
  return symbol.replace("/", "").toUpperCase();
}

export { tiingoPricesUrl, tiingoRows };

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
 *   market?: TiingoMarket,
 * }} options
 * @returns {Promise<{ candles: TiingoCandle[], skippedInvalidCandleTimes: string[] }>}
 */
export async function fetchTiingoCandles({
  apiKey,
  symbol,
  timeframe,
  count,
  now = new Date(),
  market = "fx",
}) {
  const resampleFreq = tiingoResampleFrequency[timeframe];
  const weekly = BARS_PER_WEEK[market];
  if (!weekly) throw new Error(`Unknown Tiingo market "${market}".`);
  if (!resampleFreq || !weekly[timeframe]) {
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
  const calendarDays = Math.ceil((count / weekly[timeframe]) * 7 * 1.1) + 14;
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
      market,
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

/**
 * Current bid and ask for a crypto pair or a US stock. Outside stock market
 * hours IEX may report no bid or ask; the last trade price is then used for
 * both and the quote is marked `estimated`.
 *
 * @param {{ apiKey: string, symbol: string, market: "crypto" | "iex", fetchImpl?: typeof fetch }} options
 */
export async function fetchTiingoTopOfBook({ apiKey, symbol, market, fetchImpl = fetch }) {
  if (!apiKey) throw new Error("TIINGO_API_KEY is not configured on the server.");
  const ticker = toTiingoTicker(symbol).toLowerCase();
  const url = market === "crypto"
    ? new URL(`https://api.tiingo.com/tiingo/crypto/top?tickers=${ticker}`)
    : new URL(`https://api.tiingo.com/iex/?tickers=${ticker}`);
  const response = await fetchImpl(url, {
    headers: { authorization: `Token ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Tiingo could not fetch the current ${symbol} quote (HTTP ${response.status}).`);
  }
  const payload = await response.json();
  const row = market === "crypto" ? payload?.[0]?.topOfBookData?.[0] : payload?.[0];
  const bid = Number(row?.bidPrice);
  const ask = Number(row?.askPrice);
  const last = Number(market === "crypto" ? row?.lastPrice : row?.tngoLast ?? row?.last);
  const timestamp = row?.quoteTimestamp ?? row?.timestamp ?? row?.lastSaleTimestamp;
  if (typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp))) {
    throw new Error(`Tiingo returned an incomplete ${symbol} quote.`);
  }
  if (bid > 0 && ask >= bid) {
    return { bid, ask, quoteTimestamp: new Date(timestamp).toISOString(), estimated: false };
  }
  if (last > 0) return { bid: last, ask: last, quoteTimestamp: new Date(timestamp).toISOString(), estimated: true };
  throw new Error(`Tiingo returned no usable ${symbol} price.`);
}
