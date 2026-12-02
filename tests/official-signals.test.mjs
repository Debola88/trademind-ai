import assert from "node:assert/strict";
import test from "node:test";
import { buildOfficialSignal } from "../apps/web/src/lib/official-signals/build-signal.ts";
import { paperOrderProblem } from "../apps/web/src/lib/official-signals/paper-order-check.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-25T12:05:00Z");

function candles(count, stepMs, price = 1.1) {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(NOW - (count - index) * stepMs).toISOString(),
    open: price,
    high: price + 0.0005,
    low: price - 0.0005,
    close: price,
  }));
}

const input = (overrides = {}) => ({
  pair: "EUR/USD",
  strategyMode: "trend-pullback",
  maxStopAtrByTimeframe: { H1: 2, H4: 2 },
  candles: { hourly: candles(120, HOUR), fourHour: candles(60, 4 * HOUR), daily: candles(220, 24 * HOUR), monitoring: candles(40, HOUR / 4) },
  feeds: {},
  nowMs: NOW,
  ...overrides,
});

test("no candles, no signal", () => {
  assert.equal(buildOfficialSignal(input({ candles: { hourly: [], fourHour: [], daily: [], monitoring: [] } })), null);
});

test("without fresh feeds a signal never asks for a trade, and says why", () => {
  const built = buildOfficialSignal(input());
  assert.ok(built);
  assert.equal(built.signal.direction, "WAIT");
  assert.equal(built.signal.dataFreshness.status, "STALE");
  assert.match(built.signal.note, /STRATEGY DATA STALE/);
  assert.equal(built.request.pair, "EUR/USD");
  assert.equal(built.request.signalKey, built.signal.signalKey);
  assert.equal(built.signal.strategyName, "Trend Pullback");
  assert.equal(buildOfficialSignal(input({ strategyMode: "trend-trading" })).signal.strategyName, "Trend Trading");
});

const readySignal = {
  direction: "BUY",
  dataFreshness: { status: "FRESH" },
  entry: 1.1,
  entryMin: 1.0995,
  entryMax: 1.1005,
  stop: 1.098,
  target: 1.105,
  validFrom: new Date(NOW - HOUR / 2).toISOString(),
  validUntil: new Date(NOW + HOUR / 2).toISOString(),
  entryStatus: "READY",
};
const freshQuote = new Date(NOW - 10_000).toISOString();

test("a ready signal at a price inside its zone may become a paper order", () => {
  assert.equal(paperOrderProblem(readySignal, 1.1, freshQuote, NOW), null);
});

test("a paper order is refused for a waiting setup, stale data, an old quote, a bad price or an expired plan", () => {
  assert.match(paperOrderProblem({ ...readySignal, direction: "WAIT" }, 1.1, freshQuote, NOW), /waiting for confirmation/);
  assert.match(paperOrderProblem({ ...readySignal, dataFreshness: { status: "STALE" } }, 1.1, freshQuote, NOW), /stale/);
  assert.match(paperOrderProblem(readySignal, 1.1, new Date(NOW - 5 * 60_000).toISOString(), NOW), /older than 60 seconds/);
  assert.ok(paperOrderProblem(readySignal, 1.2, freshQuote, NOW), "a price outside the zone is refused");
  assert.match(paperOrderProblem({ ...readySignal, entryStatus: "EXPIRED" }, 1.1, freshQuote, NOW), /outside its valid entry window/);
  assert.match(paperOrderProblem(readySignal, 1.1, new Date(NOW + HOUR - 10_000).toISOString(), NOW + HOUR), /outside its valid entry window/);
});

// ---------------------------------------------------------------- built on the server

const { officialSignalsFlow, clearOfficialSignalsCache } = await import("../apps/web/src/lib/server/official-signals-flows.ts");

const STEP = { "1h": HOUR, "4h": 4 * HOUR, "1day": 24 * HOUR, "15min": HOUR / 4 };

function feed(symbol, timeframe) {
  return {
    symbol,
    interval: timeframe,
    candles: candles(timeframe === "1day" ? 220 : 120, STEP[timeframe]),
    freshness: { status: "STALE", reason: "test", candleAgeMs: null, fetchAgeMs: null },
    fetchedAt: null,
    latestCandleAt: new Date(NOW).toISOString(),
    latestClosedCandleAt: null,
    latestClosedCandleCloseAt: null,
    storedPrice: 1.1,
    priceType: "STORED_CANDLE_CLOSE",
    source: "test",
  };
}

/** One database query per timeframe; `fail` timeframes throw, `missing` "SYMBOL timeframe" entries have no candles. */
function fakeFeeds({ fail = [], missing = [] } = {}) {
  const calls = [];
  return {
    calls,
    now: () => NOW,
    async loadFeeds(symbols, timeframe) {
      calls.push(timeframe);
      if (fail.includes(timeframe)) throw new Error("database down");
      return new Map(symbols.filter((symbol) => !missing.includes(`${symbol} ${timeframe}`)).map((symbol) => [symbol, feed(symbol, timeframe)]));
    },
  };
}

test("the server builds all four pairs' signals in one response, and reuses them for a minute", async () => {
  clearOfficialSignalsCache();
  const deps = fakeFeeds();
  const first = await officialSignalsFlow(new URLSearchParams({ strategy: "trend-trading" }), deps);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.signals.map((signal) => signal.pair), ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]);
  assert.ok(first.body.signals.every((signal) => signal.strategyName === "Trend Trading"));
  assert.deepEqual(Object.keys(first.body.requests).sort(), ["AUD/USD", "EUR/USD", "GBP/USD", "USD/JPY"]);
  assert.equal(first.body.error, null);
  assert.equal(deps.calls.length, 4, "one query per timeframe, for every pair at once");

  await officialSignalsFlow(new URLSearchParams({ strategy: "trend-trading" }), deps);
  assert.equal(deps.calls.length, 4, "the second request within a minute reuses the first");
  await officialSignalsFlow(new URLSearchParams({ strategy: "trend-trading", h1: "1.5" }), deps);
  assert.equal(deps.calls.length, 8, "different stop limits are a different result");
});

test("a timeframe that fails, or a market missing required candles, is named; the rest still come back and nothing is reused", async () => {
  clearOfficialSignalsCache();
  const deps = fakeFeeds({ fail: ["4h"] });
  const result = await officialSignalsFlow(new URLSearchParams(), deps);
  assert.match(result.body.error, /Partial signal data: Unable to load four-hour candles\./);
  assert.equal(result.body.signals.length, 4, "a missing four-hour feed still leaves a signal from the hourly one");
  await officialSignalsFlow(new URLSearchParams(), deps);
  assert.equal(deps.calls.length, 8, "a partial result is fetched again next time");

  clearOfficialSignalsCache();
  const gap = await officialSignalsFlow(new URLSearchParams(), fakeFeeds({ missing: ["USD/JPY 1h", "AUD/USD 15min"] }));
  assert.match(gap.body.error, /No USD\/JPY hourly candles are stored\./);
  assert.doesNotMatch(gap.body.error, /AUD\/USD/, "15-minute candles are optional (crypto and stocks have none)");
});

test("stop limits outside 0.1–10 ATR fall back to the defaults", async () => {
  clearOfficialSignalsCache();
  const deps = fakeFeeds();
  const sane = await officialSignalsFlow(new URLSearchParams({ h1: "2", h4: "2.5" }), deps);
  const wild = await officialSignalsFlow(new URLSearchParams({ h1: "999", h4: "-1" }), deps);
  assert.deepEqual(wild.body, sane.body, "out-of-range limits are the defaults, so the cached default result is reused");
});

test("a closed market suggests no trade and says it is closed; cards say what was checked", () => {
  const closed = buildOfficialSignal(input({ marketOpen: false }));
  assert.equal(closed.signal.direction, "WAIT");
  assert.equal(closed.signal.marketOpen, false);
  assert.match(closed.signal.dataFreshness.reason, /market is closed/);
  const open = buildOfficialSignal(input());
  assert.match(open.signal.checked, /^Daily trend · /);
  assert.doesNotMatch(open.signal.checked, /1H entry/, "a waiting setup does not claim an entry timeframe");
  assert.equal(open.signal.assetClass, "fx");
  assert.equal(open.signal.marketName, "Euro / US Dollar");
});

test("signals cover every market the server lists, gold and indices included, and know when each is open", async () => {
  clearOfficialSignalsCache();
  const deps = { ...fakeFeeds(), markets: async () => ["EUR/USD", "XAU/USD", "GER40"] };
  // Wednesday 25 Nov 2026 12:05 UTC: FX, gold and the German index are all open.
  const result = await officialSignalsFlow(new URLSearchParams(), deps);
  assert.deepEqual(result.body.signals.map((signal) => signal.pair), ["EUR/USD", "XAU/USD", "GER40"]);
  assert.deepEqual(result.body.signals.map((signal) => signal.assetClass), ["fx", "commodity", "index"]);
  assert.ok(result.body.signals.every((signal) => signal.marketOpen === true));
  assert.equal(deps.calls.length, 4);
});
