import assert from "node:assert/strict";
import test from "node:test";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { describeCondition, describeSeries } from "../packages/shared/src/strategy-dsl/describe.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";

const MS = { M15: 15 * 60_000, H1: 3_600_000, H4: 4 * 3_600_000, D1: 86_400_000 };

/** A deterministic random walk, so every rule type gets a chance to fire. */
function walk(count, stepMs, seed = 7) {
  let state = seed;
  const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let close = 1.1;
  return Array.from({ length: count }, (_, index) => {
    const open = close;
    close = Math.max(0.5, open + (random() - 0.5) * 0.004 + Math.sin(index / 40) * 0.0006);
    return {
      time: new Date(Date.UTC(2026, 0, 5) + index * stepMs).toISOString(),
      open,
      high: Math.max(open, close) + random() * 0.0015,
      low: Math.min(open, close) - random() * 0.0015,
      close,
    };
  });
}

test("explain() reaches exactly the decision entry() does, for every preset on every candle", () => {
  let signals = 0;
  // Two simple strategies that fire often, alongside every preset.
  const simple = (id, entry, extra = {}) => ({
    id,
    definition: {
      meta: { name: id },
      entryTimeframe: "H1",
      series: { close: { type: "price", field: "close" }, ema10: { type: "ema", period: 10 } },
      entry,
      stop: { type: "signalCandle", bufferAtr: 0.5 },
      target: { type: "rr", r: 2 },
      ...extra,
    },
  });
  const cases = [
    ...STRATEGY_PRESETS,
    simple("cross", { long: { op: "crossesAbove", left: "close", right: "ema10" }, short: { op: "crossesBelow", left: "close", right: "ema10" } }),
    simple("tight", { long: { op: ">", left: "close", right: "ema10" } }, { stop: { type: "atr", multiple: 3, maxStopAtr: 2 }, filters: { minRewardRisk: 3 } }),
  ];
  for (const preset of cases) {
    const compiled = compileStrategy(preset.definition);
    const entryCandles = walk(700, MS[compiled.entryTimeframe]);
    const prepared = compiled.prepare({ entryCandles, dailyCandles: walk(400, 86_400_000, 11) });
    for (let i = 0; i < prepared.length; i += 1) {
      const explained = prepared.explain(i);
      assert.deepEqual(explained.signal, prepared.entry(i), `${preset.id} at candle ${i}`);
      assert.equal(explained.blockedBy === null, explained.signal !== null, `${preset.id} at candle ${i}: a reason exactly when there is no trade`);
      if (explained.signal) signals += 1;
    }
  }
  assert.ok(signals > 0, "the fixture produces some signals, so both paths are exercised");
});

test("rules read as plain words", () => {
  const series = { close: { type: "price", field: "close" }, fast: { type: "ema", period: 20 }, rsi: { type: "rsi", period: 14 }, trend: { type: "sma", period: 200, timeframe: "D1" } };
  assert.equal(describeCondition({ op: "crossesAbove", left: "fast", right: { series: "trend", offset: 1 } }, series), "EMA 20 crosses above SMA 200 (daily) 1 candle ago");
  assert.equal(describeCondition({ all: [{ op: "<", left: "rsi", right: 30 }, { op: "rising", series: "fast", candles: 3 }] }, series), "RSI 14 below 30 and EMA 20 rising for 3 candles");
  assert.equal(describeSeries({ type: "bollinger", period: 20, stdDev: 2, output: "upper" }), "Bollinger upper band");
  assert.equal(describeCondition({ op: ">", left: "weekly", right: 0 }, { weekly: { type: "structureTrend", strength: 2, timeframe: "W1" } }), "Weekly market structure is up");
});

test("an explanation lists each entry rule with whether it held", () => {
  const compiled = compileStrategy({
    meta: { name: "Test" },
    entryTimeframe: "H1",
    series: { close: { type: "price", field: "close" }, ema10: { type: "ema", period: 10 }, rsi: { type: "rsi", period: 14 } },
    entry: { long: { all: [{ op: ">", left: "close", right: "ema10" }, { op: "<", left: "rsi", right: 0 }] } },
    stop: { type: "signalCandle", bufferAtr: 0.5 },
    target: { type: "rr", r: 2 },
  });
  const prepared = compiled.prepare({ entryCandles: walk(200, MS.H1) });
  const explained = prepared.explain(199);
  assert.equal(explained.signal, null);
  assert.equal(explained.blockedBy, "Its entry rules are not all met.");
  assert.deepEqual(explained.long.map((check) => check.rule), ["Close above EMA 10", "RSI 14 below 0"]);
  assert.equal(explained.long[1].met, false, "RSI is never below 0");
  assert.match(prepared.explain(3).blockedBy, /Not enough price history/);
});
