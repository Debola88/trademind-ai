import assert from "node:assert/strict";
import test from "node:test";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { describeCondition } from "../packages/shared/src/strategy-dsl/describe.mjs";

const HOUR = 3_600_000;
const candle = (i, close) => ({ time: new Date(Date.UTC(2026, 0, 5) + i * HOUR).toISOString(), open: close, high: close + 0.1, low: close - 0.1, close });

const definition = () => ({
  meta: { name: "Follow the other market" },
  entryTimeframe: "H1",
  series: { close: { type: "price", field: "close" }, other: { type: "price", field: "close", market: "US10Y" } },
  entry: { long: { op: ">", left: "other", right: { series: "other", offset: 1 } } },
  stop: { type: "atr", multiple: 2 },
  target: { type: "none" },
  timeStopCandles: 5,
});

test("series from another market are refused unless research use is switched on", () => {
  const plain = validateStrategy(definition());
  assert.equal(plain.valid, false);
  assert.ok(plain.errors.some((e) => e.path === "series.other.market" && /another market/.test(e.message)));
  assert.equal(validateStrategy(definition(), { crossMarket: true }).valid, true);
});

test("an unknown market is refused", () => {
  const bad = definition();
  bad.series.other.market = "NOT-A-MARKET";
  const result = validateStrategy(bad, { crossMarket: true });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.path === "series.other.market" && /Must be one of/.test(e.message)));
});

test("the other market's candles drive the signal and nothing is read before its candle closed", () => {
  const traded = Array.from({ length: 40 }, (_, i) => candle(i, 1.1 + i * 0.0001));
  // The other market rises on every candle from index 20; at index 19 it is flat.
  const other = Array.from({ length: 40 }, (_, i) => candle(i, i < 20 ? 100 : 100 + (i - 19)));
  const compiled = compileStrategy(definition());
  const prepared = compiled.prepare({ entryCandles: traded, marketCandles: { US10Y: { entry: other } } });
  assert.equal(prepared.entry(19), null, "flat other market gives no long");
  assert.equal(prepared.entry(20)?.direction, "BUY", "the rise is seen on the candle it closes");
  assert.equal(prepared.seriesValue("other", 20), 101);
  assert.throws(() => compiled.prepare({ entryCandles: traded }), /US10Y candles are required/);
});

test("the other market is lined up by time, not by position", () => {
  const traded = Array.from({ length: 30 }, (_, i) => candle(i, 1.1));
  // The other market is missing its first 10 candles; its value must still land on the right hour.
  const other = Array.from({ length: 20 }, (_, i) => candle(i + 10, 100 + i));
  const prepared = compileStrategy(definition()).prepare({ entryCandles: traded, marketCandles: { US10Y: { entry: other } } });
  assert.equal(prepared.seriesValue("other", 5), null, "no other-market value before its history starts");
  assert.equal(prepared.seriesValue("other", 12), 102, "hour 12 is the other market's third candle");
});

test("a plain-English description names the other market", () => {
  const def = definition();
  const text = describeCondition(def.entry.long, def.series);
  assert.match(text, /US10Y/);
});

// ---- plumbing: registry, plan limits, downloads and the test runner

import { getInstrument, INSTRUMENT_SYMBOLS, isInstrumentSymbol, isReferenceSymbol, REFERENCE_SYMBOLS } from "../packages/shared/src/instruments/registry.mjs";
import { authorizeCandleRequest, authorizeStrategy, PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";
import { marketsUsed } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { authorizeRunDownload } from "../apps/api/src/lib/tester-store.ts";
import { runStrategyTest } from "../apps/web/src/lib/tester/run-test.ts";

test("reference markets store prices but are never offered as tradable markets", () => {
  assert.deepEqual([...REFERENCE_SYMBOLS], ["US10Y", "DE10Y"]);
  for (const symbol of REFERENCE_SYMBOLS) {
    assert.equal(isReferenceSymbol(symbol), true);
    assert.equal(getInstrument(symbol)?.referenceOnly, true);
    assert.equal(INSTRUMENT_SYMBOLS.includes(symbol), false);
    assert.equal(isInstrumentSymbol(symbol), false, "so they cannot be chosen as a market to trade");
  }
  assert.equal(isReferenceSymbol("EUR/USD"), false);
});

test("which other markets a strategy reads, and whether it needs their entry candles", () => {
  assert.deepEqual(marketsUsed(definition()), [{ market: "US10Y", needsEntry: true }]);
  const dailyOnly = definition();
  dailyOnly.series.other.timeframe = "D1";
  assert.deepEqual(marketsUsed(dailyOnly), [{ market: "US10Y", needsEntry: false }]);
  dailyOnly.entryTimeframe = "D1";
  assert.deepEqual(marketsUsed(dailyOnly), [{ market: "US10Y", needsEntry: true }], "a daily strategy's entry candles are daily");
  assert.deepEqual(marketsUsed({ series: { a: { type: "price" } } }), []);
});

test("another market as a signal is a Pro feature", () => {
  const usesBond = definition();
  assert.equal(authorizeStrategy(PLAN_LIMITS.free, usesBond, ["EUR/USD"]).ok, false);
  assert.match(authorizeStrategy(PLAN_LIMITS.free, usesBond, ["EUR/USD"]).message, /part of Pro/);
  assert.equal(authorizeStrategy(PLAN_LIMITS.pro, usesBond, ["EUR/USD"]).ok, true);
  const noSignals = { ...definition(), series: { close: { type: "price", field: "close" } } };
  assert.equal(authorizeStrategy(PLAN_LIMITS.free, noSignals, ["EUR/USD"]).ok, true, "plain strategies are unaffected");

  assert.equal(authorizeCandleRequest(PLAN_LIMITS.free, { symbol: "US10Y", timeframe: "D1", purpose: "signal" }).ok, false);
  assert.equal(authorizeCandleRequest(PLAN_LIMITS.pro, { symbol: "US10Y", timeframe: "D1", purpose: "signal" }).ok, true);
  assert.equal(authorizeCandleRequest(PLAN_LIMITS.pro, { symbol: "US10Y", timeframe: "D1" }).ok, false, "a reference market is not a tradable download");
});

test("a registered test may download the markets its rules read, and only those", () => {
  const now = Date.now();
  const run = { status: "started", pairs: ["EUR/USD"], entryTimeframe: "H1", signalMarkets: ["US10Y"], createdAt: new Date(now) };
  assert.equal(authorizeRunDownload(run, { symbol: "US10Y", timeframe: "D1" }, now).ok, true);
  assert.equal(authorizeRunDownload(run, { symbol: "US10Y", timeframe: "H1" }, now).ok, true);
  assert.equal(authorizeRunDownload(run, { symbol: "DE10Y", timeframe: "D1" }, now).ok, false);
  assert.equal(authorizeRunDownload({ ...run, signalMarkets: [] }, { symbol: "US10Y", timeframe: "D1" }, now).ok, false);
});

test("the tester loads the other market's candles and runs the rules on them", async () => {
  const day = 86_400_000;
  const start = Date.UTC(2024, 0, 1);
  const make = (count, fn) => Array.from({ length: count }, (_, i) => {
    const close = fn(i);
    return { time: new Date(start + i * day).toISOString(), open: close, high: close + 0.4, low: close - 0.4, close };
  });
  // Daily everything: the traded market wobbles, the other market trends up and down in long swings.
  const traded = make(500, (i) => 100 + Math.sin(i / 7) * 3);
  const bond = make(500, (i) => 100 + Math.sin(i / 25) * 8);
  const asked = [];
  const loadCandles = async (symbol, timeframe) => { asked.push(`${symbol}|${timeframe}`); return symbol === "US10Y" ? bond : traded; };
  const strategy = {
    meta: { name: "Follow the bond" },
    entryTimeframe: "D1",
    series: { bond: { type: "price", field: "close", market: "US10Y" } },
    entry: {
      long: { op: ">", left: "bond", right: { series: "bond", offset: 10 } },
      short: { op: "<", left: "bond", right: { series: "bond", offset: 10 } },
    },
    stop: { type: "atr", multiple: 2 },
    target: { type: "none" },
    timeStopCandles: 5,
  };
  const { report } = await runStrategyTest({ request: { definition: strategy, pairs: ["EUR/USD"], testDays: 60 }, loadCandles });
  assert.ok(asked.includes("US10Y|D1"));
  assert.ok(report.tradeCount > 0, "the other market's moves produced trades");
  // Without the other market's candles the test refuses clearly.
  await assert.rejects(
    runStrategyTest({ request: { definition: strategy, pairs: ["EUR/USD"], testDays: 60 }, loadCandles: async (symbol) => (symbol === "US10Y" ? [] : traded) }),
    /No price history is stored for US10Y/,
  );
});

// ---- review fixes

import { trimToSignalData } from "../apps/web/src/lib/tester/run-test.ts";
import { availableInstrument } from "../apps/web/src/lib/server/markets.ts";

test("a test stops where a signal market's prices stop, instead of reusing its last frozen price", () => {
  const day = 86_400_000;
  const start = Date.UTC(2026, 10, 1);
  const make = (n) => Array.from({ length: n }, (_, i) => ({ time: new Date(start + i * day).toISOString(), open: 1, high: 1, low: 1, close: 1 }));
  const traded = make(40);
  const signal = make(24); // stops 16 days before the traded market
  const out = trimToSignalData(traded, traded, { US10Y: signal });
  assert.equal(out.daily.length, 24);
  assert.equal(out.notes.length, 1);
  assert.match(out.notes[0], /US10Y prices stop on 2026-11-24/);
  // A small lag (weekend, one slow refresh) is not a gap.
  const fine = trimToSignalData(traded, traded, { US10Y: make(38) });
  assert.equal(fine.daily.length, 40);
  assert.deepEqual(fine.notes, []);
});

test("signal-only bond markets are not viewable or tradable through the ordinary market routes", () => {
  const before = process.env.NEXT_PUBLIC_CFD_ENABLED;
  process.env.NEXT_PUBLIC_CFD_ENABLED = "true";
  try {
    assert.equal(availableInstrument("US10Y"), null);
    assert.equal(availableInstrument("DE10Y"), null);
    assert.equal(availableInstrument("US10Y", { allowReference: true })?.symbol, "US10Y");
    assert.equal(availableInstrument("EUR/USD")?.symbol, "EUR/USD");
    assert.equal(availableInstrument("US500")?.symbol, "US500");
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_CFD_ENABLED;
    else process.env.NEXT_PUBLIC_CFD_ENABLED = before;
  }
});

test("a bond market cannot be chosen as the market to test", async () => {
  const strategy = definition();
  strategy.entryTimeframe = "D1";
  await assert.rejects(runStrategyTest({ request: { definition: strategy, pairs: ["US10Y"], testDays: 60 }, loadCandles: async () => [] }), /Unsupported market: US10Y/);
});
