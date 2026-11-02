import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateGoLiveGate,
  GO_LIVE_THRESHOLDS,
  monteCarloRisk,
  summarizeR,
} from "../packages/shared/src/strategy-validation.mjs";
import { TREND_PULLBACK_STRATEGY_VERSION } from "../packages/shared/src/strategy/trend-pullback.mjs";
import { runTrendPullbackWalkForward } from "../apps/web/src/lib/backtesting/walk-forward.ts";
import { getLiveGoLiveStatus } from "../apps/api/src/lib/signal-log-store.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

test("R summary reports expectancy, confidence interval, win rate and profit factor", () => {
  const summary = summarizeR([2, -1, 2, -1]);
  assert.equal(summary.trades, 4);
  assert.equal(summary.avgR, 0.5);
  assert.equal(summary.winRatePct, 50);
  assert.equal(summary.profitFactor, 2);
  assert.ok(summary.ciLowR < 0.5 && summary.ciHighR > 0.5);

  assert.equal(summarizeR([]).avgR, null);
  assert.equal(summarizeR([1, 1]).profitFactor, Infinity);
});

test("go-live gate passes only with enough trades and a positive, significant edge", () => {
  const strong = Array.from({ length: 120 }, (_, index) => (index % 2 === 0 ? 2 : -1));
  const passed = evaluateGoLiveGate(strong);
  assert.equal(passed.passed, true);
  assert.ok(passed.checks.every((check) => check.passed));

  const tooFew = evaluateGoLiveGate(strong.slice(0, 50));
  assert.equal(tooFew.passed, false);
  assert.equal(tooFew.checks.find((check) => check.id === "sample").passed, false);

  // Zero average R: plenty of trades, but no edge.
  const noEdge = evaluateGoLiveGate(
    Array.from({ length: 200 }, (_, index) => (index % 2 === 0 ? 1 : -1)),
  );
  assert.equal(noEdge.passed, false);
  assert.equal(noEdge.checks.find((check) => check.id === "expectancy").passed, false);
  assert.equal(noEdge.checks.find((check) => check.id === "confidence").passed, false);

  // Small positive average R but too noisy for the interval to exclude zero.
  const noisy = evaluateGoLiveGate(
    Array.from({ length: 120 }, (_, index) => (index % 2 === 0 ? 3.05 : -3)),
  );
  assert.equal(noisy.checks.find((check) => check.id === "expectancy").passed, true);
  assert.equal(noisy.checks.find((check) => check.id === "confidence").passed, false);
  assert.equal(noisy.passed, false);
  assert.equal(GO_LIVE_THRESHOLDS.minTrades, 100);
});

test("Monte Carlo risk is reproducible and reflects losing trade sets", () => {
  const rValues = [2, -1, -1, 2, -1, 1.5, -1, 2];
  const first = monteCarloRisk(rValues, { runs: 500, seed: 7 });
  const second = monteCarloRisk(rValues, { runs: 500, seed: 7 });
  assert.deepEqual(first, second);
  assert.ok(first.p95MaxDrawdownPct >= first.medianMaxDrawdownPct);

  const allLosses = monteCarloRisk([-1, -1, -1], { runs: 100 });
  assert.equal(allLosses.probabilityOfLossPct, 100);
  assert.equal(monteCarloRisk([]), null);
});

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// A drifting random walk with regular pullbacks, so the strategy finds setups.
function makeCandles(startMs, count, durationMs, stepSize, seed) {
  const random = seededRandom(seed);
  const candles = [];
  let price = 1.1;
  for (let index = 0; index < count; index += 1) {
    const cycle = Math.sin(index / 9) * stepSize * 1.5;
    const change = stepSize * 0.25 + cycle + (random() - 0.5) * stepSize * 2;
    const open = price;
    const close = Math.max(0.5, open + change);
    candles.push({
      time: new Date(startMs + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + random() * stepSize,
      low: Math.min(open, close) - random() * stepSize,
      close,
    });
    price = close;
  }
  return candles;
}

function makeDataset() {
  const startMs = Date.UTC(2024, 0, 1);
  const dailyCandles = makeCandles(startMs, 260, DAY, 0.004, 11);
  const hourlyStartMs = startMs + 140 * DAY;
  const hourlyCandles = makeCandles(hourlyStartMs, 120 * 24, HOUR, 0.0006, 23);
  return { dailyCandles, hourlyCandles };
}

const costs = { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };

test("walk-forward folds never use data from after their test window", () => {
  const { dailyCandles, hourlyCandles } = makeDataset();
  const options = {
    symbol: "EUR/USD",
    costs,
    trainDays: 30,
    testDays: 15,
    minTrainTrades: 1,
  };
  const original = runTrendPullbackWalkForward({ ...options, dailyCandles, hourlyCandles });
  assert.ok(original.folds.length >= 2, "expected at least two folds");

  // Test windows tile forward without overlapping.
  for (let index = 1; index < original.folds.length; index += 1) {
    assert.equal(original.folds[index].testStart, original.folds[index - 1].testEnd);
  }
  for (const trade of original.outOfSampleTrades) {
    const entry = Date.parse(trade.entryTime);
    assert.ok(
      original.folds.some(
        (fold) => entry >= Date.parse(fold.testStart) && entry < Date.parse(fold.testEnd),
      ),
    );
  }

  // Rewrite everything from the second fold's test window onwards. The first
  // fold's choice and results must not change, or it was seeing the future.
  const cutoff = Date.parse(original.folds[1].testStart);
  const distort = (candle) =>
    Date.parse(candle.time) >= cutoff
      ? {
          ...candle,
          open: candle.open * 0.9,
          high: candle.high * 0.95,
          low: candle.low * 0.85,
          close: candle.close * 0.88,
        }
      : candle;
  const distorted = runTrendPullbackWalkForward({
    ...options,
    dailyCandles: dailyCandles.map(distort),
    hourlyCandles: hourlyCandles.map(distort),
  });
  assert.deepEqual(distorted.folds[0], original.folds[0]);
});

test("walk-forward rejects invalid windows and returns no folds without history", () => {
  assert.throws(
    () =>
      runTrendPullbackWalkForward({
        symbol: "EUR/USD",
        dailyCandles: [],
        hourlyCandles: [],
        costs,
        testDays: 0,
      }),
    /must be positive/,
  );
  const empty = runTrendPullbackWalkForward({
    symbol: "EUR/USD",
    dailyCandles: [],
    hourlyCandles: [],
    costs,
  });
  assert.equal(empty.folds.length, 0);
});

test("live go-live status counts only filled trades for the current strategy version", async () => {
  let params;
  const client = {
    async query(sql, values) {
      assert.match(sql, /origin = 'server'/);
      params = values;
      return {
        rows: [
          { result: "TARGET_HIT", result_r: "1.9" },
          { result: "STOP_HIT", result_r: "-1.02" },
          { result: "NOT_FILLED", result_r: null },
          { result: "EXPIRED", result_r: "0.3" },
        ],
      };
    },
  };
  const status = await getLiveGoLiveStatus(client);
  assert.deepEqual(params, [TREND_PULLBACK_STRATEGY_VERSION]);
  assert.equal(status.strategyVersion, TREND_PULLBACK_STRATEGY_VERSION);
  assert.equal(status.notFilledCount, 1);
  assert.equal(status.gate.summary.trades, 3);
  assert.equal(status.gate.passed, false);
});
