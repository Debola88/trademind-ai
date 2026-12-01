import assert from "node:assert/strict";
import test from "node:test";
import { storedTimeframe, tradeWindow, TIMEFRAME_MS } from "../apps/web/src/lib/charts/trade-window.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-28T12:00:00Z");

test("a short trade shows 60 candles before entry and 15 after exit", () => {
  const range = tradeWindow("2026-11-20T10:00:00Z", "2026-11-20T16:00:00Z", "1h", NOW);
  assert.equal(range.timeframe, "1h");
  assert.equal(range.from.toISOString(), new Date(Date.parse("2026-11-20T10:00:00Z") - 60 * HOUR).toISOString());
  assert.equal(range.to.toISOString(), new Date(Date.parse("2026-11-20T16:00:00Z") + 15 * HOUR).toISOString());
});

test("an open trade runs to now and never past it", () => {
  const range = tradeWindow("2026-11-28T08:00:00Z", null, "1h", NOW);
  assert.equal(range.to.getTime(), NOW);
});

test("a long trade moves to bigger candles so the chart stays readable", () => {
  const range = tradeWindow("2026-08-01T00:00:00Z", "2026-11-01T00:00:00Z", "15min", NOW);
  assert.equal(range.timeframe, "1day");
  assert.ok((range.to.getTime() - range.from.getTime()) / TIMEFRAME_MS[range.timeframe] < 600 * 2);
});

test("strategy timeframes map to stored candle timeframes", () => {
  assert.deepEqual(["M15", "H1", "H4", "D1", undefined].map(storedTimeframe), ["15min", "1h", "4h", "1day", "1h"]);
});

const { ema } = await import("../apps/web/src/lib/charts/ema.ts");

test("the chart's EMA starts at the simple average and then weights recent closes", () => {
  // Period 3: k = 0.5. Seed = (1+2+3)/3 = 2; then 4*0.5 + 2*0.5 = 3; then 5*0.5 + 3*0.5 = 4.
  assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(ema([1, 2], 3), [null, null], "too few candles: no value yet");
});
