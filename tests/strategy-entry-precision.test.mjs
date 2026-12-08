import assert from "node:assert/strict";
import test from "node:test";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { evaluateLatestSignal } from "../packages/shared/src/strategy-runner/live.mjs";

// A trade enters only on a candle where EVERY rule is true at its close.
// State rules (trend up, price above a line) may have been true for a while;
// a cross is an event and counts only on the candle it happens. Nothing that
// happened earlier "carries over" to make a later candle qualify.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 5); // a Monday

const candle = (time, close, wick = 0.0005) => ({ time: new Date(time).toISOString(), open: close, high: close + wick, low: close - wick, close });

/**
 * Weekday daily candles with flat hourly candles inside each day. `dailyClose`
 * and `hourlyClose(dayIndex, hour)` set the prices.
 */
function market({ days, dailyClose, hourlyClose }) {
  const daily = [];
  const hourly = [];
  for (let day = 0; day < days; day += 1) {
    const time = START + day * DAY;
    if ([0, 6].includes(new Date(time).getUTCDay())) continue;
    const index = daily.length;
    daily.push(candle(time, dailyClose(index)));
    for (let hour = 0; hour < 24; hour += 1) hourly.push(candle(time + hour * HOUR, hourlyClose(index, hour)));
  }
  return { daily, hourly };
}

const firing = (prepared) => {
  const fired = [];
  for (let index = 0; index < prepared.length; index += 1) if (prepared.entry(index)) fired.push(index);
  return fired;
};

const base = { meta: { name: "test" }, entryTimeframe: "H1", stop: { type: "pips", pips: 20 }, target: { type: "rr", r: 2 } };

test("a daily cross is one event: it fires on one hourly candle, not on all 24 of that day", () => {
  // Daily closes fall for 20 days, then jump: the daily close crosses its SMA once.
  const { daily, hourly } = market({ days: 40, dailyClose: (d) => (d < 20 ? 1.2 - d * 0.001 : 1.3), hourlyClose: (d) => (d < 20 ? 1.2 - d * 0.001 : 1.3) });
  const prepared = compileStrategy({
    ...base,
    series: { dClose: { type: "price", field: "close", timeframe: "D1" }, dSma: { type: "sma", period: 5, timeframe: "D1" } },
    entry: { long: { op: "crossesAbove", left: "dClose", right: "dSma" } },
  }).prepare({ entryCandles: hourly, dailyCandles: daily });
  const fired = firing(prepared);
  assert.equal(fired.length, 1);
  // It fires on the first hourly candle that closes after that daily candle closed.
  const dailyClosedAt = Date.parse(daily[20].time) + DAY;
  assert.equal(Date.parse(hourly[fired[0]].time) + HOUR, dailyClosedAt);
});

test("a cross that happened earlier does not let a later candle enter when the last rule turns true", () => {
  // The daily cross happens at the close of day 20. The hourly price only gets
  // above 1.31 later, from the 6th hour of the next day. With the old
  // behaviour the stale cross was still "true" then, and a trade entered.
  const { daily, hourly } = market({
    days: 40,
    dailyClose: (d) => (d < 20 ? 1.2 - d * 0.001 : 1.3),
    hourlyClose: (d, h) => (d === 21 && h >= 6 ? 1.315 : d < 20 ? 1.2 - d * 0.001 : 1.3),
  });
  const prepared = compileStrategy({
    ...base,
    series: {
      close: { type: "price", field: "close" },
      dClose: { type: "price", field: "close", timeframe: "D1" },
      dSma: { type: "sma", period: 5, timeframe: "D1" },
    },
    entry: { long: { all: [{ op: "crossesAbove", left: "dClose", right: "dSma" }, { op: ">", left: "close", right: 1.31 }] } },
  }).prepare({ entryCandles: hourly, dailyCandles: daily });
  assert.deepEqual(firing(prepared), []);
});

test("a trend that has held for days plus a fresh trigger enters on the trigger candle only", () => {
  // Daily closes rise every day (trend up throughout). Hourly closes sit at
  // 1.0 except one jump on day 30, hour 10: a single cross above 1.05.
  const { daily, hourly } = market({
    days: 50,
    dailyClose: (d) => 1 + d * 0.001,
    hourlyClose: (d, h) => (d === 30 && h >= 10 ? 1.06 : 1.0),
  });
  const prepared = compileStrategy({
    ...base,
    series: {
      close: { type: "price", field: "close" },
      dClose: { type: "price", field: "close", timeframe: "D1" },
      dSma: { type: "sma", period: 10, timeframe: "D1" },
    },
    entry: { long: { all: [{ op: ">", left: "dClose", right: "dSma" }, { op: "crossesAbove", left: "close", right: 1.05 }] } },
  }).prepare({ entryCandles: hourly, dailyCandles: daily });
  const fired = firing(prepared);
  assert.equal(fired.length, 1);
  assert.equal(hourly[fired[0]].time, new Date(Date.parse(daily[30].time) + 10 * HOUR).toISOString());
});

test("if one rule is false on the candle, there is no entry, however long the others have been true", () => {
  const { daily, hourly } = market({ days: 50, dailyClose: (d) => 1 + d * 0.001, hourlyClose: (d, h) => (d === 30 && h >= 10 ? 1.06 : 1.0) });
  const prepared = compileStrategy({
    ...base,
    series: {
      close: { type: "price", field: "close" },
      dClose: { type: "price", field: "close", timeframe: "D1" },
      dSma: { type: "sma", period: 10, timeframe: "D1" },
    },
    // The trend rule now points the wrong way: daily close BELOW its SMA.
    entry: { long: { all: [{ op: "<", left: "dClose", right: "dSma" }, { op: "crossesAbove", left: "close", right: 1.05 }] } },
  }).prepare({ entryCandles: hourly, dailyCandles: daily });
  assert.deepEqual(firing(prepared), []);
});

test("on a daily entry chart, a cross compares with the previous day", () => {
  const { daily } = market({ days: 40, dailyClose: (d) => (d < 20 ? 1.2 - d * 0.001 : 1.3), hourlyClose: () => 1 });
  const prepared = compileStrategy({
    ...base,
    entryTimeframe: "D1",
    series: { close: { type: "price", field: "close" }, sma: { type: "sma", period: 5 } },
    entry: { long: { op: "crossesAbove", left: "close", right: "sma" } },
  }).prepare({ entryCandles: daily, dailyCandles: daily });
  assert.deepEqual(firing(prepared), [20]);
});

test("the live runner makes the same decision as the backtest on every candle", () => {
  const { daily, hourly } = market({ days: 50, dailyClose: (d) => 1 + d * 0.001, hourlyClose: (d, h) => (d === 30 && h >= 10 ? 1.06 : 1.0) });
  const compiled = compileStrategy({
    ...base,
    series: {
      close: { type: "price", field: "close" },
      dClose: { type: "price", field: "close", timeframe: "D1" },
      dSma: { type: "sma", period: 10, timeframe: "D1" },
    },
    entry: { long: { all: [{ op: ">", left: "dClose", right: "dSma" }, { op: "crossesAbove", left: "close", right: 1.05 }] } },
  });
  const backtest = firing(compiled.prepare({ entryCandles: hourly, dailyCandles: daily }));
  const live = [];
  // Replay as the live job sees it: only candles that had closed by "now".
  for (let index = 300; index < hourly.length; index += 1) {
    const nowMs = Date.parse(hourly[index].time) + HOUR;
    const seen = hourly.slice(0, index + 1);
    const seenDaily = daily.filter((day) => Date.parse(day.time) + DAY <= nowMs);
    const { index: evaluated, signal } = evaluateLatestSignal({ prepared: compiled.prepare({ entryCandles: seen, dailyCandles: seenDaily }), entryMs: HOUR, nowMs });
    assert.equal(evaluated, index);
    if (signal) live.push(index);
  }
  assert.deepEqual(live, backtest.filter((index) => index >= 300));
  assert.equal(live.length, 1);
});

test("the affected-strategy check finds crosses on another timeframe, and only those", async () => {
  const { higherTimeframeCrosses } = await import("../scripts/find-higher-timeframe-crosses.mjs");
  const definition = {
    entryTimeframe: "H1",
    series: { close: { type: "price", field: "close" }, ema: { type: "ema", period: 20 }, dSma: { type: "sma", period: 5, timeframe: "D1" }, hSma: { type: "sma", period: 5, timeframe: "H1" } },
    entry: {
      long: { all: [{ op: "crossesAbove", left: "close", right: "ema" }, { op: "crossesAbove", left: { series: "close", offset: 1 }, right: "dSma" }] },
      short: { op: "crossesBelow", left: "close", right: "hSma" },
    },
    exits: { long: [{ not: { op: "crossesBelow", left: "dSma", right: 1.1 } }] },
  };
  assert.deepEqual(higherTimeframeCrosses(definition), ["entry.long.all[1]", "exits.long[0].not"]);
  assert.deepEqual(higherTimeframeCrosses(null), []);
});

// ---------------------------------------------------------------- optional confirmation

/** Hourly candles whose closes are given one per candle. */
function hourlyFrom(closes) {
  return closes.map((close, index) => candle(START + index * HOUR, close));
}
const confirmDefinition = (long, confirmCandles) => ({
  ...base,
  series: { close: { type: "price", field: "close" } },
  entry: { long },
  ...(confirmCandles === undefined ? {} : { filters: { confirmCandles } }),
});
const fire = (definition, closes) => firing(compileStrategy(definition).prepare({ entryCandles: hourlyFrom(closes), dailyCandles: [] }));
// 20 quiet candles so ATR(14) is ready, then the scenario.
const quiet = Array(20).fill(1.0);

test("confirmation is off unless asked for, and changes nothing then", () => {
  const closes = [...quiet, 1.06, 1.07, 1.0, 1.08, 1.0];
  assert.deepEqual(fire(confirmDefinition({ op: ">", left: "close", right: 1.05 }), closes), [20, 21, 23]);
});

test("with confirmation, a setup must still hold on the next candle(s) before entering", () => {
  // Above 1.05 for two candles (20, 21), back down, then up for one candle only (23).
  const closes = [...quiet, 1.06, 1.07, 1.0, 1.08, 1.0];
  const rule = { op: ">", left: "close", right: 1.05 };
  assert.deepEqual(fire(confirmDefinition(rule, 1), closes), [21], "the one-candle setup at 23 never confirms");
  assert.deepEqual(fire(confirmDefinition(rule, 2), closes), [], "two more candles were never reached");
  assert.deepEqual(fire(confirmDefinition(rule, 2), [...quiet, 1.06, 1.07, 1.08, 1.0]), [22]);
});

test("a cross is confirmed when price crosses and stays on that side", () => {
  const rule = { op: "crossesAbove", left: "close", right: 1.05 };
  // Crosses at 20 and stays above: confirmed at 21 (one candle) or 22 (two).
  assert.deepEqual(fire(confirmDefinition(rule, 1), [...quiet, 1.06, 1.07, 1.08]), [21]);
  assert.deepEqual(fire(confirmDefinition(rule, 2), [...quiet, 1.06, 1.07, 1.08]), [22]);
  // Crosses at 20, falls back at 21: never confirmed, even when it crosses again at 22.
  assert.deepEqual(fire(confirmDefinition(rule, 1), [...quiet, 1.06, 1.0, 1.06]), []);
  // Without confirmation the same data enters on both crosses.
  assert.deepEqual(fire(confirmDefinition(rule), [...quiet, 1.06, 1.0, 1.06]), [20, 22]);
});

test("every rule must hold on every candle of the confirmation, together", () => {
  // Two rules: close above 1.05, and close above the previous close.
  const rule = { all: [{ op: ">", left: "close", right: 1.05 }, { op: ">", left: "close", right: { series: "close", offset: 1 } }] };
  // At 21 the price is above 1.05 but fell from 20: rule two fails, no entry at 21.
  assert.deepEqual(fire(confirmDefinition(rule, 1), [...quiet, 1.08, 1.07, 1.09]), []);
  assert.deepEqual(fire(confirmDefinition(rule, 1), [...quiet, 1.06, 1.07, 1.06]), [21]);
});

test("the explanation says when a setup is waiting for confirmation", () => {
  const prepared = compileStrategy(confirmDefinition({ op: ">", left: "close", right: 1.05 }, 2)).prepare({ entryCandles: hourlyFrom([...quiet, 1.06]), dailyCandles: [] });
  assert.match(prepared.explain(20).blockedBy, /waits for them to hold for 2 more candles/);
});

test("confirmation is validated and described", async () => {
  const { validateStrategy } = await import("../packages/shared/src/strategy-dsl/schema.mjs");
  for (const bad of [0, 11, 1.5, "2"]) assert.equal(validateStrategy(confirmDefinition({ op: ">", left: "close", right: 1 }, bad)).valid, false, String(bad));
  for (const good of [1, 10]) assert.equal(validateStrategy(confirmDefinition({ op: ">", left: "close", right: 1 }, good)).valid, true, String(good));
  const { describeStrategy } = await import("../apps/web/src/lib/builder/definition.ts");
  const lines = describeStrategy(validateStrategy(confirmDefinition({ op: ">", left: "close", right: 1 }, 1)).definition);
  assert.ok(lines.some((line) => /still hold 1 candle after the setup/.test(line)));
});

test("with confirmation, the live runner decides as the backtest does", () => {
  const closes = [...quiet, ...Array.from({ length: 200 }, (_, k) => 1 + 0.08 * Math.sin(k / 6))];
  const compiled = compileStrategy(confirmDefinition({ op: "crossesAbove", left: "close", right: 1.02 }, 2));
  const candles = hourlyFrom(closes);
  const backtest = firing(compiled.prepare({ entryCandles: candles, dailyCandles: [] }));
  const live = [];
  for (let index = 20; index < candles.length; index += 1) {
    const nowMs = Date.parse(candles[index].time) + HOUR;
    if (evaluateLatestSignal({ prepared: compiled.prepare({ entryCandles: candles.slice(0, index + 1), dailyCandles: [] }), entryMs: HOUR, nowMs }).signal) live.push(index);
  }
  assert.ok(backtest.length > 2);
  assert.deepEqual(live, backtest);
});
