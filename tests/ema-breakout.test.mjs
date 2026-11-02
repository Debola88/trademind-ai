import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateCandles,
  buildEmaBreakoutSignal,
  emaBreakoutExitTriggered,
  emaStrict,
} from "../packages/shared/src/strategy/ema-breakout.mjs";
import { runTrendPullbackWalkForward } from "../apps/web/src/lib/backtesting/walk-forward.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const M15 = 15 * 60 * 1000;

function fromCloses(closes, startMs, durationMs, wick = 0.1) {
  return closes.map((close, index) => {
    const open = index === 0 ? close : closes[index - 1];
    return {
      time: new Date(startMs + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + wick,
      low: Math.min(open, close) - wick,
      close,
    };
  });
}

// Uptrend with roughly two-week pullbacks every 40 days, so both weekly and
// daily charts form higher highs and higher lows.
const risingDaily = fromCloses(
  Array.from({ length: 260 }, (_, index) =>
    1 + index * 0.002 + (index % 40 < 25 ? 0 : -0.006 * (index % 40 - 24)),
  ),
  Date.UTC(2025, 0, 5),
  DAY,
  0.001,
);

// Flat hourly market just around 1.1000, ending with a close below the EMA.
function flatHourly(count, startMs) {
  return Array.from({ length: count }, (_, index) => {
    const close = index % 2 === 0 ? 1.1001 : 1.0999;
    const open = index % 2 === 0 ? 1.0999 : 1.1001;
    return {
      time: new Date(startMs + index * HOUR).toISOString(),
      open,
      high: Math.max(open, close) + 0.0002,
      low: Math.min(open, close) - 0.0002,
      close,
    };
  });
}

test("strict EMA stays empty until a full period exists", () => {
  const series = emaStrict([1, 2, 3, 4, 5], 3);
  assert.deepEqual(series.slice(0, 2), [null, null]);
  assert.equal(series[2], 2);
  assert.equal(series[3], 3);
  assert.deepEqual(emaStrict([1, 2], 3), [null, null]);
});

test("15-minute candles roll up into hours and the unfinished hour is dropped", () => {
  const start = Date.UTC(2026, 9, 1, 8);
  const candles = fromCloses([1, 2, 3, 4, 5, 6], start, M15, 0);
  const hours = aggregateCandles(candles, HOUR, M15);
  assert.equal(hours.length, 1);
  assert.deepEqual(hours[0], {
    time: new Date(start).toISOString(),
    open: 1,
    high: 4,
    low: 1,
    close: 4,
  });
});

test("swing variant buys a close above the 50 EMA when weekly and daily are bullish", () => {
  const startMs = Date.parse(risingDaily.at(-1).time) + DAY;
  const hourly = flatHourly(80, startMs);
  hourly.push({
    time: new Date(startMs + 80 * HOUR).toISOString(),
    open: 1.0999,
    high: 1.1005,
    low: 1.0998,
    close: 1.1004,
  });
  const signal = buildEmaBreakoutSignal({
    symbol: "EUR/USD",
    variant: "swing",
    dailyCandles: risingDaily,
    entryCandles: hourly,
  });
  assert.equal(signal.direction, "BUY", signal.reason);
  assert.equal(signal.entryTimeframe, "H1");
  assert.ok(signal.stopLoss < 1.0998);
  const risk = 1.1004 - signal.stopLoss;
  assert.ok(Math.abs(signal.takeProfit - (1.1004 + 2 * risk)) < 1e-12);
  assert.equal(signal.riskReward, 2);
  assert.match(signal.strategyVersion, /^ema-breakout@.*\/swing$/);
});

test("oversized breakout candles and missing trend agreement return WAIT", () => {
  const startMs = Date.parse(risingDaily.at(-1).time) + DAY;
  const hourly = flatHourly(80, startMs);
  hourly.push({
    time: new Date(startMs + 80 * HOUR).toISOString(),
    open: 1.0999,
    high: 1.104,
    low: 1.0985,
    close: 1.1035,
  });
  const big = buildEmaBreakoutSignal({
    symbol: "EUR/USD",
    variant: "swing",
    dailyCandles: risingDaily,
    entryCandles: hourly,
  });
  assert.equal(big.direction, "WAIT");
  assert.match(big.reason, /too large/);

  const noTrend = buildEmaBreakoutSignal({
    symbol: "EUR/USD",
    variant: "swing",
    dailyCandles: [],
    entryCandles: hourly,
  });
  assert.equal(noTrend.direction, "WAIT");
  assert.match(noTrend.reason, /must agree/);
});

test("early exit triggers when price closes back across the 50 EMA", () => {
  const start = Date.UTC(2026, 0, 1);
  const rising = fromCloses(Array.from({ length: 60 }, (_, index) => 1 + index * 0.001), start, HOUR, 0.0001);
  assert.equal(emaBreakoutExitTriggered(rising, "BUY"), false);
  assert.equal(emaBreakoutExitTriggered(rising, "SELL"), true);
  const dropped = [
    ...rising,
    { time: new Date(start + 60 * HOUR).toISOString(), open: 1.059, high: 1.059, low: 1.0, close: 1.0 },
  ];
  assert.equal(emaBreakoutExitTriggered(dropped, "BUY"), true);
});

function randomWalk(startMs, count, durationMs, step, seed) {
  let state = seed;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const candles = [];
  let price = 1.1;
  for (let index = 0; index < count; index += 1) {
    const open = price;
    const close = Math.max(0.5, open + Math.sin(index / 40) * step + (random() - 0.5) * step * 2);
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

test("walk-forward runs the 15-minute EMA breakout with 15-minute entry candles", () => {
  const startMs = Date.UTC(2024, 0, 7);
  const result = runTrendPullbackWalkForward({
    symbol: "EUR/USD",
    strategy: "ema-breakout-day",
    dailyCandles: randomWalk(startMs, 260, DAY, 0.004, 3),
    hourlyCandles: randomWalk(startMs + 200 * DAY, 45 * 24 * 4, M15, 0.0003, 7),
    costs: { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 },
    trainDays: 20,
    testDays: 10,
  });
  assert.equal(result.strategy, "ema-breakout-day");
  assert.ok(result.folds.length >= 1);
  assert.ok(result.folds.every((fold) => fold.chosenMaxStopAtr === null));
  for (const trade of result.outOfSampleTrades) {
    // Entries happen on 15-minute boundaries.
    assert.equal(Date.parse(trade.entryTime) % M15, 0);
  }
});
