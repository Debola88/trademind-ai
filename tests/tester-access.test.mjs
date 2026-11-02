import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as testerCandles } from "../apps/web/src/app/api/tester/candles/route.ts";
import { resolvePlanId } from "../apps/api/src/lib/entitlements.ts";
import { decodeCandles, encodeCandles } from "../packages/shared/src/tester/candle-codec.mjs";
import {
  authorizeCandleRequest,
  authorizeStrategy,
  getPlanLimits,
  PLAN_LIMITS,
} from "../packages/shared/src/tester/entitlements.mjs";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 2);

test("the free plan is limited to EUR/USD, H1/H4 entries and one year of history", () => {
  const free = PLAN_LIMITS.free;
  const allowed = authorizeCandleRequest(free, { symbol: "EUR/USD", timeframe: "H1" }, NOW);
  assert.equal(allowed.ok, true);
  assert.equal(allowed.sinceMs, NOW - 365 * DAY);

  const otherPair = authorizeCandleRequest(free, { symbol: "GBP/USD", timeframe: "H1" }, NOW);
  assert.equal(otherPair.ok, false);
  assert.equal(otherPair.status, 403);
  assert.match(otherPair.message, /GBP\/USD/);

  const fast = authorizeCandleRequest(free, { symbol: "EUR/USD", timeframe: "M15" }, NOW);
  assert.equal(fast.ok, false);
  assert.match(fast.message, /M15/);
});

test("daily candles are available on every plan and are not cut by the history limit", () => {
  const daily = authorizeCandleRequest(PLAN_LIMITS.free, { symbol: "EUR/USD", timeframe: "D1" }, NOW);
  assert.equal(daily.ok, true);
  assert.equal(daily.sinceMs, Number.NEGATIVE_INFINITY);
});

test("the pro plan includes every pair and timeframe with long history", () => {
  const pro = PLAN_LIMITS.pro;
  for (const symbol of ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]) {
    assert.equal(authorizeCandleRequest(pro, { symbol, timeframe: "M15" }, NOW).ok, true);
  }
  assert.equal(pro.testsPerMonth, null);
});

test("a strategy is checked against the plan before any data is fetched", () => {
  assert.equal(authorizeStrategy(PLAN_LIMITS.free, { entryTimeframe: "H1" }, ["EUR/USD"]).ok, true);
  const pairs = authorizeStrategy(PLAN_LIMITS.free, { entryTimeframe: "H1" }, ["EUR/USD", "USD/JPY"]);
  assert.equal(pairs.ok, false);
  assert.match(pairs.message, /USD\/JPY/);
  const timeframe = authorizeStrategy(PLAN_LIMITS.free, { entryTimeframe: "M15" }, ["EUR/USD"]);
  assert.equal(timeframe.ok, false);
  assert.equal(authorizeStrategy(PLAN_LIMITS.pro, { entryTimeframe: "M15" }, ["GBP/USD"]).ok, true);
});

test("unknown plans fall back to the most restrictive plan", () => {
  assert.equal(getPlanLimits("enterprise"), PLAN_LIMITS.free);
});

test("the default plan is configurable and ignores unknown values", () => {
  const previous = process.env.TESTER_DEFAULT_PLAN;
  try {
    delete process.env.TESTER_DEFAULT_PLAN;
    assert.equal(resolvePlanId(), "pro");
    process.env.TESTER_DEFAULT_PLAN = "free";
    assert.equal(resolvePlanId(), "free");
    process.env.TESTER_DEFAULT_PLAN = "bogus";
    assert.equal(resolvePlanId(), "pro");
  } finally {
    if (previous === undefined) delete process.env.TESTER_DEFAULT_PLAN;
    else process.env.TESTER_DEFAULT_PLAN = previous;
  }
});

test("candles survive a round trip through the compact format", () => {
  const candles = [
    { time: "2026-01-05T00:00:00.000Z", open: 1.1, high: 1.102, low: 1.099, close: 1.101 },
    { time: "2026-01-05T01:00:00.000Z", open: 1.101, high: 1.103, low: 1.1, close: 1.1025 },
  ];
  const encoded = encodeCandles(candles);
  assert.equal(encoded.count, 2);
  assert.deepEqual(decodeCandles(JSON.parse(JSON.stringify(encoded))), candles);
});

test("malformed, invalid or unordered candle data is rejected", () => {
  const good = encodeCandles([
    { time: "2026-01-05T00:00:00.000Z", open: 1, high: 1, low: 1, close: 1 },
    { time: "2026-01-05T01:00:00.000Z", open: 1, high: 1, low: 1, close: 1 },
  ]);
  assert.throws(() => decodeCandles(null), /malformed/);
  assert.throws(() => decodeCandles({ ...good, close: [1] }), /malformed/);
  assert.throws(() => decodeCandles({ ...good, open: [1, "x"] }), /invalid value/);
  assert.throws(() => decodeCandles({ ...good, high: [1, Number.NaN] }), /invalid value/);
  assert.throws(() => decodeCandles({ ...good, times: [good.times[1], good.times[0]] }), /chronological/);
});

test("the tester candles endpoint requires a signed-in user", async () => {
  const response = await testerCandles(
    new NextRequest("http://localhost/api/tester/candles?symbol=EUR%2FUSD&timeframe=H1"),
  );
  assert.equal(response.status, 401);
});
