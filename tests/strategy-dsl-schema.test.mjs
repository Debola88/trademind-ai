import assert from "node:assert/strict";
import test from "node:test";
import {
  assertValidStrategy,
  canonicalizeStrategy,
  LIMITS,
  seriesWarmupCandles,
  validateStrategy,
} from "../packages/shared/src/strategy-dsl/schema.mjs";

// The 50 EMA breakout (swing) strategy written as a definition.
function emaBreakout() {
  return {
    meta: { name: "  EMA breakout  " },
    entryTimeframe: "H1",
    series: {
      close: { type: "price", field: "close" },
      ema50: { type: "ema", period: 50 },
      weeklyTrend: { type: "structureTrend", timeframe: "W1" },
      dailyTrend: { type: "structureTrend", timeframe: "D1" },
      atr14: { type: "atr", period: 14 },
    },
    entry: {
      long: {
        all: [
          { op: "crossesAbove", left: "close", right: "ema50" },
          { op: ">", left: "weeklyTrend", right: 0 },
          { op: ">", left: "dailyTrend", right: 0 },
        ],
      },
      short: {
        all: [
          { op: "crossesBelow", left: "close", right: "ema50" },
          { op: "<", left: "weeklyTrend", right: 0 },
          { op: "<", left: "dailyTrend", right: 0 },
        ],
      },
    },
    stop: { type: "signalCandle", bufferAtr: 0.1, maxStopAtr: 1.5 },
    target: { type: "rr", r: 2 },
    exits: {
      long: [{ op: "crossesBelow", left: "close", right: "ema50" }],
      short: [{ op: "crossesAbove", left: "close", right: "ema50" }],
    },
  };
}

const paths = (result) => result.errors.map((error) => error.path);

test("a complete strategy validates and gets defaults filled in", () => {
  const result = validateStrategy(emaBreakout());
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(result.definition.meta.name, "EMA breakout");
  assert.equal(result.definition.risk.riskPercent, 1);
  assert.deepEqual(result.definition.filters, {});
  assert.equal(validateStrategy({ ...emaBreakout(), exits: undefined }).definition.exits.long.length, 0);
  assert.equal(assertValidStrategy(emaBreakout()).entryTimeframe, "H1");
});

test("validation never throws and rejects non-objects", () => {
  for (const input of [null, undefined, "x", 5, [], () => {}]) {
    const result = validateStrategy(input);
    assert.equal(result.valid, false);
    assert.equal(result.definition, null);
  }
  assert.throws(() => assertValidStrategy({}), /Invalid strategy definition/);
});

test("unknown fields are rejected everywhere instead of being ignored", () => {
  const strategy = emaBreakout();
  strategy.extra = 1;
  strategy.series.ema50.colour = "blue";
  strategy.stop.shiny = true;
  strategy.entry.long.all[0].bonus = 1;
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.deepEqual(
    paths(result).sort(),
    [".extra", "entry.long.all[0].bonus", "series.ema50.colour", "stop.shiny"].sort(),
  );
});

test("series settings are range-checked and required settings enforced", () => {
  const strategy = emaBreakout();
  strategy.series.ema50.period = LIMITS.maxPeriod + 1;
  strategy.series.fast = { type: "macd", fast: 26, slow: 12, signal: 9 };
  strategy.series.rsi = { type: "rsi" };
  strategy.series["bad name"] = { type: "price", field: "close" };
  strategy.series.weird = { type: "voodoo" };
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.ok(paths(result).includes("series.ema50.period"));
  assert.ok(paths(result).includes("series.fast.fast"));
  assert.ok(paths(result).includes("series.rsi.period"));
  assert.ok(paths(result).includes("series.bad name"));
  assert.ok(paths(result).includes("series.weird.type"));
});

test("a series cannot use a timeframe shorter than the entry timeframe", () => {
  const strategy = emaBreakout();
  strategy.series.ema50.timeframe = "M15";
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.deepEqual(paths(result), ["series.ema50.timeframe"]);
  assert.match(result.errors[0].message, /shorter than the entry timeframe/);
});

test("conditions must reference existing series and have a real comparison", () => {
  const strategy = emaBreakout();
  strategy.entry.long = { all: [{ op: ">", left: "nope", right: 3 }, { op: ">", left: 1, right: 2 }] };
  strategy.entry.short = { op: "sideways", left: "close", right: "ema50" };
  strategy.exits = { long: [{ op: "rising", series: "ema50", candles: 0 }] };
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.ok(paths(result).includes("entry.long.all[0].left"));
  assert.ok(paths(result).includes("entry.long.all[1]"));
  assert.ok(paths(result).includes("entry.short.op"));
  assert.ok(paths(result).includes("exits.long[0].candles"));
});

test("operands accept offsets, and offsets are bounded", () => {
  const strategy = emaBreakout();
  strategy.entry.long = { op: ">", left: { series: "close", offset: 1 }, right: { series: "ema50", offset: 0 } };
  assert.equal(validateStrategy(strategy).valid, true);
  strategy.entry.long = { op: ">", left: { series: "close", offset: LIMITS.maxOffset + 1 }, right: 1 };
  assert.equal(validateStrategy(strategy).valid, false);
});

test("deeply nested or oversized condition trees are rejected", () => {
  let deep = { op: ">", left: "close", right: "ema50" };
  for (let level = 0; level < LIMITS.maxConditionDepth + 1; level += 1) deep = { not: deep };
  const nested = emaBreakout();
  nested.entry.long = deep;
  assert.match(validateStrategy(nested).errors[0].message, /nested at most/);

  const wide = emaBreakout();
  wide.entry.long = {
    any: Array.from({ length: LIMITS.maxConditionNodes + 5 }, () => ({ op: ">", left: "close", right: "ema50" })),
  };
  assert.match(validateStrategy(wide).errors[0].message, /Too many conditions/);
});

test("too many series are rejected", () => {
  const strategy = emaBreakout();
  for (let index = 0; index < LIMITS.maxSeries; index += 1) {
    strategy.series[`s${index}`] = { type: "sma", period: 10 + index };
  }
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.ok(paths(result).includes("series"));
});

test("stop and target types are validated, including swing references", () => {
  const strategy = emaBreakout();
  strategy.stop = { type: "swing", longSeries: "ema50" };
  strategy.target = { type: "rr", r: 0 };
  const result = validateStrategy(strategy);
  assert.ok(paths(result).includes("stop.longSeries"));
  assert.ok(paths(result).includes("stop.shortSeries"));
  assert.ok(paths(result).includes("target.r"));

  strategy.series.swingLow = { type: "swing", kind: "low", strength: 2, basis: "body" };
  strategy.series.swingHigh = { type: "swing", kind: "high", strength: 2, basis: "body" };
  strategy.stop = { type: "swing", longSeries: "swingLow", shortSeries: "swingHigh", bufferAtr: 0.25 };
  strategy.target = { type: "level", longSeries: "swingHigh", shortSeries: "swingLow" };
  assert.equal(validateStrategy(strategy).valid, true);

  // A high swing cannot protect a long, and each wanted side needs a series.
  strategy.stop = { type: "swing", longSeries: "swingHigh", shortSeries: "swingHigh" };
  assert.ok(paths(validateStrategy(strategy)).includes("stop.longSeries"));
  strategy.target = { type: "level", longSeries: "swingHigh" };
  assert.ok(paths(validateStrategy(strategy)).includes("target.shortSeries"));

  strategy.stop = { type: "magic" };
  assert.ok(paths(validateStrategy(strategy)).includes("stop.type"));
});

test("a strategy with no target needs some other way to close trades", () => {
  const strategy = emaBreakout();
  strategy.target = { type: "none" };
  strategy.exits = { long: [], short: [] };
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  assert.match(result.errors[0].message, /exit condition or a time stop/);
  strategy.timeStopCandles = 48;
  assert.equal(validateStrategy(strategy).valid, true);
});

test("filters and risk settings are bounded", () => {
  const strategy = emaBreakout();
  strategy.filters = {
    sessions: [{ startHour: 7, endHour: 12 }, { startHour: 25, endHour: 30 }],
    days: [1, 1, 9],
    minRewardRisk: 0,
  };
  strategy.risk = { riskPercent: 50, maxDailyLosses: 0 };
  const result = validateStrategy(strategy);
  assert.equal(result.valid, false);
  for (const expected of [
    "filters.sessions[1].startHour",
    "filters.sessions[1].endHour",
    "filters.days",
    "filters.minRewardRisk",
    "risk.riskPercent",
    "risk.maxDailyLosses",
  ]) {
    assert.ok(paths(result).includes(expected), expected);
  }

  strategy.filters = { sessions: [{ startHour: 7, endHour: 12 }], days: [1, 2, 3, 4, 5], minRewardRisk: 1.5 };
  strategy.risk = { riskPercent: 0.5, maxDailyLosses: 3 };
  assert.equal(validateStrategy(strategy).valid, true);
});

test("at least one side must be defined and names are required", () => {
  const strategy = emaBreakout();
  delete strategy.entry.long;
  delete strategy.entry.short;
  strategy.meta = { name: "   " };
  const result = validateStrategy(strategy);
  assert.ok(paths(result).includes("entry"));
  assert.ok(paths(result).includes("meta.name"));
});

test("canonical text ignores key order so identical strategies hash the same", () => {
  const a = emaBreakout();
  const b = JSON.parse(JSON.stringify(a));
  b.series = Object.fromEntries(Object.entries(b.series).reverse());
  b.stop = { maxStopAtr: 1.5, bufferAtr: 0.1, type: "signalCandle" };
  assert.equal(canonicalizeStrategy(a), canonicalizeStrategy(b));
  b.target.r = 3;
  assert.notEqual(canonicalizeStrategy(a), canonicalizeStrategy(b));
});

test("warm-up needs are reported per series", () => {
  const warmup = seriesWarmupCandles({
    close: { type: "price", field: "close" },
    ema50: { type: "ema", period: 50 },
    rsi14: { type: "rsi", period: 14 },
    macd: { type: "macd", fast: 12, slow: 26, signal: 9 },
  });
  assert.deepEqual(warmup, { close: 1, ema50: 50, rsi14: 15, macd: 35 });
});
