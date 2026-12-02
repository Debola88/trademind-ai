import assert from "node:assert/strict";
import test from "node:test";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { runWalkForward } from "../packages/shared/src/backtest/walk-forward.mjs";
import { authorizeStrategy, getPlanLimits } from "../packages/shared/src/tester/entitlements.mjs";

const DAY = 86_400_000;

/** About four years of weekday daily candles with slow trends, so crosses happen. */
function dailyCandles(count = 1000) {
  const candles = [];
  let close = 1.1;
  let time = Date.UTC(2023, 0, 2);
  while (candles.length < count) {
    const weekday = new Date(time).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      const open = close;
      close = open + Math.sin(candles.length / 25) * 0.004 + Math.cos(candles.length / 7) * 0.002;
      candles.push({ time: new Date(time).toISOString(), open, high: Math.max(open, close) + 0.003, low: Math.min(open, close) - 0.003, close });
    }
    time += DAY;
  }
  return candles;
}

const daily = (overrides = {}) => ({
  meta: { name: "Daily swing" },
  entryTimeframe: "D1",
  series: {
    close: { type: "price", field: "close" },
    ema20: { type: "ema", period: 20 },
    weeklyTrend: { type: "ema", period: 10, timeframe: "W1" },
  },
  // The weekly series is checked for being built, not used to filter: on this
  // smooth fixture the crossover always happens on the other side of it.
  entry: {
    long: { op: "crossesAbove", left: "close", right: "ema20" },
    short: { op: "crossesBelow", left: "close", right: "ema20" },
  },
  stop: { type: "atr", multiple: 1.5 },
  target: { type: "rr", r: 2 },
  ...overrides,
});

test("a strategy can enter on daily candles; hour-of-day filters are refused for it", () => {
  assert.equal(validateStrategy(daily()).valid, true);
  const withHours = validateStrategy(daily({ filters: { sessions: [{ startHour: 7, endHour: 16 }] } }));
  assert.equal(withHours.valid, false);
  assert.match(JSON.stringify(withHours.errors), /Trading hours do not apply/);
});

test("a daily strategy builds its weekly series from its own candles and is tested walk-forward", () => {
  const candles = dailyCandles();
  const compiled = compileStrategy(daily());
  assert.equal(compiled.entryMs, DAY);
  const prepared = compiled.prepare({ entryCandles: candles });
  assert.notEqual(prepared.seriesValue("weeklyTrend", candles.length - 1), null, "weekly EMA from the daily candles");

  const result = runWalkForward({
    definition: daily(),
    symbol: "EUR/USD",
    entryCandles: candles,
    dailyCandles: candles,
    costs: { spreadPoints: 0.4, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 },
    testDays: 180,
  });
  assert.ok(result.folds.length >= 3, "several out-of-sample windows over the history");
  assert.ok(result.outOfSampleTrades.length > 0, "daily setups are found and traded");
});

test("every plan may use daily entries", () => {
  assert.equal(authorizeStrategy(getPlanLimits("free"), daily(), ["EUR/USD"]).ok, true);
  assert.equal(authorizeStrategy(getPlanLimits("pro"), daily(), ["EUR/USD"]).ok, true);
});

test("the guided builder offers daily entries and leaves trading hours off them", async () => {
  const { GUIDED_STEPS, buildGuidedStrategy } = await import("../packages/shared/src/nl-strategy/guided.mjs");
  assert.ok(GUIDED_STEPS.find((step) => step.id === "timeframe").options.some((option) => option.id === "D1"));
  const built = buildGuidedStrategy({ timeframe: "D1", session: "london" });
  const definition = built.definition ?? built;
  assert.equal(definition.entryTimeframe, "D1");
  assert.equal(definition.filters?.sessions, undefined);
  assert.equal(validateStrategy(definition).valid, true);
});
