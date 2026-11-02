import assert from "node:assert/strict";
import test from "node:test";
import {
  runWalkForward,
  setDefinitionPath,
  warmupMillis,
} from "../packages/shared/src/backtest/walk-forward.mjs";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const costs = { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// A wandering market with swings, so an EMA cross strategy finds plenty of setups.
function randomWalk(startMs, count, durationMs, step, seed) {
  const random = seededRandom(seed);
  const candles = [];
  let price = 1.1;
  for (let index = 0; index < count; index += 1) {
    const open = price;
    const close = Math.max(0.5, open + Math.sin(index / 25) * step + (random() - 0.5) * step * 2);
    candles.push({
      time: new Date(startMs + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + random() * step,
      low: Math.min(open, close) - random() * step,
      close,
    });
    price = close;
  }
  return candles;
}

function emaCross(overrides = {}) {
  return {
    meta: { name: "EMA cross" },
    entryTimeframe: "H1",
    series: {
      close: { type: "price", field: "close" },
      ema20: { type: "ema", period: 20 },
    },
    entry: {
      long: { op: "crossesAbove", left: "close", right: "ema20" },
      short: { op: "crossesBelow", left: "close", right: "ema20" },
    },
    stop: { type: "signalCandle", bufferAtr: 0.1, maxStopAtr: 3 },
    target: { type: "rr", r: 2 },
    ...overrides,
  };
}

const START = Date.UTC(2025, 0, 6);
const hourly = randomWalk(START, 24 * 150, HOUR, 0.0006, 11);

test("setDefinitionPath copies, replaces, and refuses unsafe or missing paths", () => {
  const definition = emaCross();
  const changed = setDefinitionPath(definition, "stop.maxStopAtr", 1.5);
  assert.equal(changed.stop.maxStopAtr, 1.5);
  assert.equal(definition.stop.maxStopAtr, 3);
  assert.throws(() => setDefinitionPath(definition, "__proto__.polluted", 1), /Invalid setting path/);
  assert.throws(() => setDefinitionPath(definition, "stop.nope.deeper", 1), /does not exist/);
  assert.equal({}.polluted, undefined);
});

test("warm-up covers the slowest series across timeframes", () => {
  const withWeekly = emaCross({
    series: {
      close: { type: "price", field: "close" },
      ema20: { type: "ema", period: 20 },
      weekly: { type: "ema", period: 10, timeframe: "W1" },
    },
  });
  assert.equal(warmupMillis(emaCross()), 20 * HOUR);
  assert.equal(warmupMillis(withWeekly), 10 * 7 * DAY);
});

test("without tuning, test windows tile forward and cover only unseen candles", () => {
  const result = runWalkForward({
    definition: emaCross(),
    symbol: "EUR/USD",
    entryCandles: hourly,
    costs,
    testDays: 20,
  });
  assert.ok(result.folds.length >= 4);
  assert.ok(result.folds.every((fold) => fold.chosen === null && fold.trainTrades === 0 && fold.trainStart === null));
  for (let index = 1; index < result.folds.length; index += 1) {
    assert.equal(result.folds[index].testStart, result.folds[index - 1].testEnd);
  }
  assert.ok(result.outOfSampleTrades.length > 10);
  for (const trade of result.outOfSampleTrades) {
    const entry = Date.parse(trade.entryTime);
    assert.ok(
      result.folds.some((fold) => entry >= Date.parse(fold.testStart) && entry < Date.parse(fold.testEnd)),
    );
  }
  assert.equal(result.sensitivity.length, 1);
});

test("results for early folds do not change when later candles change", () => {
  const options = { definition: emaCross(), symbol: "EUR/USD", costs, testDays: 20 };
  const original = runWalkForward({ ...options, entryCandles: hourly });
  const cutoff = Date.parse(original.folds[2].testStart);
  const distorted = hourly.map((candle) =>
    Date.parse(candle.time) >= cutoff
      ? { ...candle, open: candle.open * 0.8, high: candle.high * 0.85, low: candle.low * 0.7, close: candle.close * 0.75 }
      : candle,
  );
  const changed = runWalkForward({ ...options, entryCandles: distorted });
  assert.deepEqual(changed.folds.slice(0, 2), original.folds.slice(0, 2));
  const early = (result) => result.outOfSampleTrades.filter((trade) => Date.parse(trade.entryTime) < cutoff);
  assert.deepEqual(early(changed).map((trade) => trade.entryTime), early(original).map((trade) => trade.entryTime));
});

test("tuning picks a value on the training window only and reports test trades", () => {
  const options = {
    definition: emaCross(),
    symbol: "EUR/USD",
    costs,
    testDays: 15,
    trainDays: 30,
    minTrainTrades: 1,
    tune: { path: "stop.maxStopAtr", values: [1, 2, 3] },
  };
  const original = runWalkForward({ ...options, entryCandles: hourly });
  assert.ok(original.folds.length >= 2);
  assert.ok(original.folds.every((fold) => [1, 2, 3].includes(fold.chosen) && fold.trainStart !== null));
  assert.equal(original.sensitivity.length, 3);
  for (const trade of original.outOfSampleTrades) {
    assert.ok([1, 2, 3].includes(trade.setting));
  }

  // Wrecking everything after the second fold's test window must not change
  // what was chosen for the first fold, which saw only earlier data.
  const cutoff = Date.parse(original.folds[1].testStart);
  const distorted = hourly.map((candle) =>
    Date.parse(candle.time) >= cutoff
      ? { ...candle, open: 0.9, high: 1.4, low: 0.6, close: 1.2 }
      : candle,
  );
  const changed = runWalkForward({ ...options, entryCandles: distorted });
  assert.deepEqual(changed.folds[0], original.folds[0]);
});

test("short or empty data returns no folds and bad settings are rejected", () => {
  const empty = runWalkForward({ definition: emaCross(), symbol: "EUR/USD", entryCandles: [], costs });
  assert.equal(empty.folds.length, 0);
  const tooShort = runWalkForward({ definition: emaCross(), symbol: "EUR/USD", entryCandles: hourly.slice(0, 100), costs, testDays: 60 });
  assert.equal(tooShort.folds.length, 0);
  assert.throws(
    () => runWalkForward({ definition: emaCross(), symbol: "EUR/USD", entryCandles: hourly, costs, testDays: 0 }),
    /must be positive/,
  );
  assert.throws(
    () =>
      runWalkForward({
        definition: emaCross(),
        symbol: "EUR/USD",
        entryCandles: hourly,
        costs,
        tune: { path: "stop.maxStopAtr", values: [2] },
      }),
    /at least two values/,
  );
  assert.throws(
    () =>
      runWalkForward({
        definition: emaCross(),
        symbol: "EUR/USD",
        entryCandles: hourly,
        costs,
        tune: { path: "stop.maxStopAtr", values: [2, -5] },
      }),
    /Invalid strategy definition/,
  );
});
