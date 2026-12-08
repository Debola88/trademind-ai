import assert from "node:assert/strict";
import test from "node:test";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";
import {
  addSeries,
  changeSeriesType,
  defaultSeries,
  describeCondition,
  describeStrategy,
  findReferences,
  newStrategy,
  removeSeries,
  renameSeries,
  uniqueSeriesName,
  updateSeries,
  validateSeriesName,
  SERIES_TYPE_LABELS,
} from "../apps/web/src/lib/builder/definition.ts";

const clone = (value) => JSON.parse(JSON.stringify(value));
const swingPreset = () => clone(STRATEGY_PRESETS.find((p) => p.id === "ema-breakout-swing").definition);
const pullbackPreset = () => clone(STRATEGY_PRESETS.find((p) => p.id === "trend-pullback-simplified").definition);

test("the starting strategy is valid", () => {
  assert.equal(validateStrategy(newStrategy()).valid, true);
});

test("every indicator type has valid default settings and a label", () => {
  for (const type of Object.keys(SERIES_TYPE_LABELS)) {
    const definition = { ...newStrategy(), series: { ...newStrategy().series, extra: defaultSeries(type) } };
    const result = validateStrategy(definition);
    assert.equal(result.valid, true, `${type}: ${JSON.stringify(result.errors)}`);
  }
});

test("new indicator names never collide", () => {
  const base = newStrategy();
  const once = addSeries(base, "ema");
  const twice = addSeries(once, "ema");
  assert.deepEqual(Object.keys(twice.series), ["close", "ema20", "ema", "ema2"]);
  assert.equal(uniqueSeriesName({ a: 1 }, "9bad name!"), "s9badname");
  assert.equal(validateStrategy(twice).valid, true);
});

test("editing an indicator changes only that indicator and clears emptied settings", () => {
  const base = newStrategy();
  const changed = updateSeries(base, "ema20", { period: 50, source: "high" });
  assert.deepEqual(changed.series.ema20, { type: "ema", period: 50, source: "high" });
  assert.deepEqual(base.series.ema20, { type: "ema", period: 20 });
  assert.equal("source" in updateSeries(changed, "ema20", { source: "" }).series.ema20, false);
  assert.equal(updateSeries(base, "missing", { period: 1 }), base);
});

test("changing an indicator's type resets its settings but keeps its timeframe", () => {
  const base = { ...newStrategy(), series: { ...newStrategy().series, ema20: { type: "ema", period: 20, timeframe: "D1" } } };
  const changed = changeSeriesType(base, "ema20", "rsi");
  assert.deepEqual(changed.series.ema20, { type: "rsi", period: 14, timeframe: "D1" });
});

test("references are found in rules, stops and targets, and block removal", () => {
  const strategy = pullbackPreset();
  assert.ok(findReferences(strategy, "ema20").length >= 5);
  assert.deepEqual(findReferences(strategy, "swingLow"), ["stop.longSeries"]);
  const blocked = removeSeries(strategy, "swingLow");
  assert.equal(blocked.definition, strategy);
  assert.deepEqual(blocked.blockedBy, ["stop.longSeries"]);

  const simple = addSeries(newStrategy(), "rsi");
  const removed = removeSeries(simple, "rsi");
  assert.deepEqual(removed.blockedBy, []);
  assert.equal("rsi" in removed.definition.series, false);
});

test("renaming rewrites every reference and the result is still valid", () => {
  for (const strategy of [swingPreset(), pullbackPreset()]) {
    const target = strategy.series.ema50 ? "ema50" : "ema20";
    const before = findReferences(strategy, target).length;
    assert.ok(before > 0);
    const renamed = renameSeries(strategy, target, "fastLine");
    assert.equal(findReferences(renamed, target).length, 0);
    assert.equal(findReferences(renamed, "fastLine").length, before);
    assert.equal(validateStrategy(renamed).valid, true, JSON.stringify(validateStrategy(renamed).errors));
    assert.equal(Object.hasOwn(renamed.series, target), false);
  }
  const pullback = renameSeries(pullbackPreset(), "swingLow", "protectLow");
  assert.equal(pullback.stop.longSeries, "protectLow");
  assert.equal(validateStrategy(pullback).valid, true);
});

test("invalid or clashing names are refused and leave the strategy unchanged", () => {
  const strategy = newStrategy();
  assert.match(validateSeriesName(strategy, "ema20", "1abc"), /letter first/);
  assert.match(validateSeriesName(strategy, "ema20", "close"), /already used/);
  assert.equal(validateSeriesName(strategy, "ema20", "ema20"), null);
  assert.equal(renameSeries(strategy, "ema20", "close"), strategy);
  assert.equal(renameSeries(strategy, "ema20", "bad name"), strategy);
  assert.equal(renameSeries(strategy, "nope", "fine"), strategy);
});

test("rules read as plain English", () => {
  assert.equal(
    describeCondition({ op: "crossesAbove", left: "close", right: "ema20" }),
    "close crosses above ema20",
  );
  assert.equal(
    describeCondition({
      all: [
        { op: ">", left: "weeklyTrend", right: 0 },
        { any: [{ op: "<=", left: { series: "low", offset: 2 }, right: "ema20" }, { op: "rising", series: "close", candles: 3 }] },
      ],
    }),
    "weeklyTrend is above 0 and (low from 2 candles ago is at or below ema20 or close has risen for 3 candles in a row)",
  );
  assert.equal(
    describeCondition({ not: { op: "between", value: "rsi", low: 30, high: 70 } }),
    "not (rsi is between 30 and 70)",
  );
});

test("a whole strategy is summarised in plain English", () => {
  const lines = describeStrategy(swingPreset());
  assert.equal(lines[0], "Looks for entries on the 1-hour chart.");
  assert.ok(lines.some((line) => line.startsWith("Buy at the close of a candle where close crosses above ema50 and weeklyTrend is above 0")));
  assert.ok(lines.some((line) => line.startsWith("Sell at the close of a candle where ")));
  assert.ok(lines.some((line) => line.includes("Skip the trade if the stop would be wider than 1.5 ATR")));
  assert.ok(lines.includes("Target: 2 times the risk."));
  assert.ok(lines.some((line) => line.startsWith("Close a buy when close is below ema50")));
  assert.equal(lines.at(-1), "Risk 1% of the account on each trade.");

  const withExtras = {
    ...newStrategy(),
    timeStopCandles: 48,
    filters: { sessions: [{ startHour: 7, endHour: 12 }], days: [1, 5], minRewardRisk: 1.5 },
    risk: { riskPercent: 0.5, maxDailyLosses: 3 },
  };
  const extra = describeStrategy(withExtras);
  assert.ok(extra.includes("Close any trade after 48 candles."));
  assert.ok(extra.includes("Only trade between 07:00 and 12:00 UTC."));
  assert.ok(extra.includes("Only trade on Monday, Friday."));
  assert.ok(extra.includes("Skip trades that offer less than 1.5R at the real entry price."));
  assert.ok(extra.includes("Risk 0.5% of the account on each trade, and stop trading for the day after 3 losses."));
});
