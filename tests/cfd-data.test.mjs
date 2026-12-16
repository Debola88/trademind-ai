import assert from "node:assert/strict";
import test from "node:test";
import { fetchOandaCandles, parseOandaCandle } from "../apps/api/src/lib/market-data/oanda-candles.mjs";
import { tiingoPricesUrl, tiingoRows } from "../apps/api/src/lib/tiingo-market-data.mjs";
import { refreshSymbols } from "../apps/api/scripts/refresh-market-data.mjs";
import { marketsFlow, updateMarketsFlow } from "../apps/web/src/lib/server/markets-flows.ts";

// ---------------------------------------------------------------- OANDA

const oandaRow = (seconds, price, complete = true) => ({
  complete,
  time: `${seconds}.000000000`,
  mid: { o: String(price), h: String(price + 1), l: String(price - 1), c: String(price) },
});

test("OANDA candles: incomplete or inconsistent rows are dropped", () => {
  assert.deepEqual(parseOandaCandle(oandaRow(1_764_000_000, 2400)), {
    time: new Date(1_764_000_000_000).toISOString(),
    open: 2400,
    high: 2401,
    low: 2399,
    close: 2400,
  });
  assert.equal(parseOandaCandle(oandaRow(1_764_000_000, 2400, false)), null);
  assert.equal(parseOandaCandle({ complete: true, time: "1", mid: { o: "1", h: "0.5", l: "1", c: "1" } }), null);
});

test("OANDA candles page forward until the present and keep the latest `count`", async () => {
  const now = new Date("2026-11-27T12:00:00Z");
  const hour = 3600;
  const startSeconds = Math.floor(now.getTime() / 1000) - 7000 * hour;
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url: new URL(url), init });
    const from = Number(new URL(url).searchParams.get("from"));
    const rows = [];
    for (let t = Math.max(from, startSeconds); rows.length < 5000 && t + hour <= now.getTime() / 1000; t += hour) rows.push(oandaRow(t, 2400));
    return new Response(JSON.stringify({ candles: rows }), { status: 200 });
  };
  const result = await fetchOandaCandles({
    instrument: "XAU_USD",
    timeframe: "1h",
    count: 6000,
    hoursPerWeek: 115,
    now,
    config: { token: "t", host: "https://api-fxpractice.oanda.com", environment: "practice", accountId: null },
    fetchImpl,
  });
  assert.equal(result.candles.length, 6000);
  assert.ok(requests.length >= 2, "a second page was requested");
  assert.equal(requests[0].init.headers.authorization, "Bearer t");
  assert.equal(requests[0].url.pathname, "/v3/instruments/XAU_USD/candles");
  assert.equal(requests[0].url.searchParams.get("price"), "M");
  // Oldest first, no duplicates across pages.
  const times = result.candles.map((candle) => candle.time);
  assert.deepEqual([...times].sort(), times);
  assert.equal(new Set(times).size, times.length);
});

test("OANDA errors explain the HTTP status without leaking the token", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ errorMessage: "Insufficient authorization" }), { status: 401 });
  await assert.rejects(
    fetchOandaCandles({ instrument: "XAU_USD", timeframe: "1h", count: 10, hoursPerWeek: 115, config: { token: "secret-token", host: "https://x", environment: "practice" }, fetchImpl }),
    (error) => /HTTP 401: Insufficient authorization/.test(error.message) && !error.message.includes("secret-token"),
  );
});

// ---------------------------------------------------------------- Tiingo

const range = { startDate: new Date("2026-11-01T00:00:00Z"), endDate: new Date("2026-11-27T00:00:00Z"), resampleFreq: "1hour" };

test("Tiingo URLs: FX keeps its upper-case ticker; crypto and stocks use their own endpoints", () => {
  assert.equal(tiingoPricesUrl({ market: "fx", symbol: "EUR/USD", timeframe: "1h", ...range }).pathname, "/tiingo/fx/EURUSD/prices");
  const crypto = tiingoPricesUrl({ market: "crypto", symbol: "BTC/USD", timeframe: "1h", ...range });
  assert.equal(crypto.pathname, "/tiingo/crypto/prices");
  assert.equal(crypto.searchParams.get("tickers"), "btcusd");
  const hourly = tiingoPricesUrl({ market: "iex", symbol: "AAPL", timeframe: "1h", ...range });
  assert.equal(hourly.pathname, "/iex/aapl/prices");
  assert.equal(hourly.searchParams.get("startDate"), "2026-11-01", "IEX intraday refuses full timestamps");
  assert.equal(hourly.searchParams.get("endDate"), "2026-11-27");
  assert.equal(hourly.searchParams.get("resampleFreq"), "1hour");
  const daily = tiingoPricesUrl({ market: "iex", symbol: "AAPL", timeframe: "1day", ...range, resampleFreq: "1day" });
  assert.equal(daily.pathname, "/tiingo/daily/aapl/prices");
  assert.equal(daily.searchParams.get("startDate"), "2026-11-01");
  assert.equal(daily.searchParams.has("resampleFreq"), false);
});

test("Tiingo rows: crypto is unwrapped and daily stocks use split-adjusted prices", () => {
  const candle = { date: "2026-11-02T00:00:00Z", open: 1, high: 2, low: 0.5, close: 1.5 };
  assert.deepEqual(tiingoRows("crypto", "1h", [{ ticker: "btcusd", priceData: [candle] }]), [candle]);
  assert.deepEqual(tiingoRows("crypto", "1h", []), []);
  assert.equal(tiingoRows("crypto", "1h", { error: "x" }), null);
  const adjusted = tiingoRows("iex", "1day", [{ date: "d", open: 400, adjOpen: 100, adjHigh: 110, adjLow: 90, adjClose: 105 }]);
  assert.deepEqual(adjusted, [{ date: "d", open: 100, high: 110, low: 90, close: 105 }]);
});

test("the refresh list defaults to every market and rejects unknown markets", () => {
  assert.equal(refreshSymbols("").length, 25);
  assert.deepEqual(refreshSymbols("US10Y,DE10Y"), ["US10Y", "DE10Y"], "bonds can be refreshed by name");
  assert.ok(["EUR/USD", "XAU/USD", "BTC/USD", "AAPL"].every((symbol) => refreshSymbols("").includes(symbol)));
  assert.deepEqual(refreshSymbols("XAU/USD, US500,XAU/USD"), ["XAU/USD", "US500"]);
  assert.throws(() => refreshSymbols("EUR/USD,DOGE"), /unknown markets: DOGE/);
});

// ---------------------------------------------------------------- markets settings

const user = { id: "u1", email: "t@example.com", role: "user", plan: "pro" };

function marketsDeps(overrides = {}) {
  const recorded = [];
  let country = null;
  return {
    recorded,
    cfdEnabled: () => true,
    getCountry: async () => country,
    setCountry: async (_id, value) => { country = value; },
    currentConsents: async () => (recorded.length ? { cfd_risk: { granted: true, version: "1", at: new Date() } } : {}),
    recordConsent: async (...args) => { recorded.push(args); },
    history: async (symbols) => new Map(symbols.filter((symbol) => symbol !== "US500").map((symbol) => [symbol, { from: "2023-01-02T00:00:00.000Z", latestCandleAt: "2026-12-01T10:00:00.000Z" }])),
    ...overrides,
  };
}

test("CFDs are hidden from the picker while switched off", async () => {
  const off = await marketsFlow(user, marketsDeps({ cfdEnabled: () => false }));
  assert.ok(off.body.markets.every((market) => market.assetClass === "fx"));
  const on = await marketsFlow(user, marketsDeps());
  assert.ok(on.body.markets.some((market) => market.symbol === "XAU/USD"));
  // Markets without stored history are listed but marked, so they cannot be chosen.
  assert.equal(on.body.markets.find((market) => market.symbol === "US500").hasData, false);
  assert.equal(on.body.markets.find((market) => market.symbol === "XAU/USD").hasData, true);
});

test("accepting the CFD warning needs a country first, an allowed one, and the current version", async () => {
  const deps = marketsDeps();
  const evidence = { ip: "1.2.3.4", userAgent: "test" };
  assert.equal((await updateMarketsFlow(user, { acceptCfdRisk: true, version: 1 }, evidence, deps)).status, 403);
  assert.equal((await updateMarketsFlow(user, { country: "usa" }, evidence, deps)).status, 400);

  await updateMarketsFlow(user, { country: "us" }, evidence, deps);
  assert.equal((await updateMarketsFlow(user, { acceptCfdRisk: true, version: 1 }, evidence, deps)).status, 403);

  await updateMarketsFlow(user, { country: "ng" }, evidence, deps);
  assert.equal((await updateMarketsFlow(user, { acceptCfdRisk: true, version: 0 }, evidence, deps)).status, 409);
  const accepted = await updateMarketsFlow(user, { acceptCfdRisk: true, version: 1 }, evidence, deps);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.cfd.riskAccepted, true);
  assert.equal(accepted.body.cfd.country, "NG");
  assert.equal(deps.recorded[0][1], "cfd_risk");
  assert.equal(deps.recorded[0][3].ip, "1.2.3.4");
});
