import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateWeeklyCandles,
  analyzeMarketStructure,
  buildTopDownStructureSignal,
  findAreasOfInterest,
  findBodySwings,
} from "../packages/shared/src/strategy/top-down-structure.mjs";
import { runTrendPullbackWalkForward } from "../apps/web/src/lib/backtesting/walk-forward.ts";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Candles whose bodies run from the previous close to this close, like a line chart.
function fromCloses(closes, startMs = Date.UTC(2025, 0, 5), durationMs = DAY) {
  return closes.map((close, index) => {
    const open = index === 0 ? close : closes[index - 1];
    return {
      time: new Date(startMs + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + 0.1,
      low: Math.min(open, close) - 0.1,
      close,
    };
  });
}

const risingZigzag = [10, 11, 12, 13, 14, 13, 12, 11, 12, 13, 14, 15, 16, 15, 14, 13, 14, 15, 16, 17, 18];

test("swing points are read from candle bodies, not wicks", () => {
  const candles = fromCloses([10, 11, 12, 11, 10]);
  // A long upper wick on a small-bodied candle must not create a swing high.
  candles[3] = { ...candles[3], high: 50 };
  const { highs } = findBodySwings(candles, 2);
  assert.deepEqual(highs, [{ index: 2, level: 12 }]);
});

test("bullish structure moves the higher low to the last swing low behind each new high", () => {
  const structure = analyzeMarketStructure(fromCloses(risingZigzag), 2);
  assert.equal(structure.trend, "BULLISH");
  assert.equal(structure.high, 18);
  assert.equal(structure.low, 13);
});

test("a body close below the higher low flips structure bearish with the last high as lower high", () => {
  const structure = analyzeMarketStructure(fromCloses([...risingZigzag, 17, 16, 15, 14, 13, 12]), 2);
  assert.equal(structure.trend, "BEARISH");
  assert.equal(structure.low, 12);
  assert.equal(structure.high, 18);

  // Closing exactly at the higher low is not a break.
  const held = analyzeMarketStructure(fromCloses([...risingZigzag, 17, 16, 15, 14, 13]), 2);
  assert.equal(held.trend, "BULLISH");
});

test("weekly candles start on Sunday and the unfinished week is dropped", () => {
  const sunday = Date.UTC(2026, 9, 4);
  const days = [];
  for (let week = 0; week < 3; week += 1) {
    const daysThisWeek = week === 2 ? 2 : 6; // third week has only Sun–Mon so far
    for (let day = 0; day < daysThisWeek; day += 1) {
      const price = 1 + week * 0.1 + day * 0.01;
      days.push({
        time: new Date(sunday + (week * 7 + day) * DAY).toISOString(),
        open: price,
        high: price + 0.005,
        low: price - 0.005,
        close: price + 0.002,
      });
    }
  }
  const weekly = aggregateWeeklyCandles(days);
  assert.equal(weekly.length, 2);
  assert.equal(weekly[0].time, new Date(sunday).toISOString());
  assert.equal(weekly[0].open, days[0].open);
  assert.equal(weekly[0].close, days[5].close);
  assert.equal(weekly[0].high, Math.max(...days.slice(0, 6).map((candle) => candle.high)));
});

test("areas of interest need repeated rejections inside the structure range", () => {
  const zones = findAreasOfInterest(
    [1.1, 1.101, 1.1015, 1.12, 1.13, 1.1305, 1.131, 1.1312, 1.05, 1.0505, 1.051],
    { tolerance: 0.002, minTouches: 3, rangeLow: 1.08, rangeHigh: 1.2, price: 1.125 },
  );
  // 1.05 cluster is below the range (below the higher low) and is ignored;
  // the single 1.12 touch is not enough; nearest zone to price comes first.
  assert.deepEqual(zones, [
    { low: 1.13, high: 1.1312, touches: 4 },
    { low: 1.1, high: 1.1015, touches: 3 },
  ]);
});

test("top-down signal waits without enough history or when weekly and daily disagree", () => {
  const short = buildTopDownStructureSignal({
    symbol: "EUR/USD",
    dailyCandles: fromCloses(risingZigzag),
    h1Candles: fromCloses(risingZigzag, Date.UTC(2025, 1, 1), HOUR),
  });
  assert.equal(short.direction, "WAIT");
  assert.match(short.reason, /Not enough/);
  assert.match(short.strategyVersion, /^top-down-structure@/);

  // Long-term uptrend, then a recent daily break lower: weekly bullish,
  // daily bearish, so no trade.
  const longRise = Array.from({ length: 220 }, (_, index) =>
    1 + index * 0.002 + (index % 10 < 6 ? 0 : -0.004 * (index % 10 - 5)),
  );
  const recentDrop = Array.from({ length: 12 }, (_, index) => longRise.at(-1) - (index + 1) * 0.01);
  const mixed = buildTopDownStructureSignal({
    symbol: "EUR/USD",
    dailyCandles: fromCloses([...longRise, ...recentDrop]),
    h1Candles: fromCloses(risingZigzag, Date.UTC(2026, 0, 1), HOUR),
  });
  assert.equal(mixed.direction, "WAIT");
  assert.match(mixed.reason, /must agree/);
});

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function randomWalk(startMs, count, durationMs, step, seed) {
  const random = seededRandom(seed);
  const candles = [];
  let price = 1.1;
  for (let index = 0; index < count; index += 1) {
    const open = price;
    const close = Math.max(0.5, open + step * 0.2 + Math.sin(index / 7) * step + (random() - 0.5) * step * 2);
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

test("walk-forward runs the top-down strategy with fixed rules and nothing tuned", () => {
  const startMs = Date.UTC(2024, 0, 7);
  const result = runTrendPullbackWalkForward({
    symbol: "EUR/USD",
    strategy: "top-down-structure",
    dailyCandles: randomWalk(startMs, 280, DAY, 0.004, 5),
    hourlyCandles: randomWalk(startMs + 160 * DAY, 120 * 24, HOUR, 0.0006, 9),
    costs: { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 },
    trainDays: 30,
    testDays: 20,
  });
  assert.equal(result.strategy, "top-down-structure");
  assert.ok(result.folds.length >= 1);
  assert.ok(result.folds.every((fold) => fold.chosenMaxStopAtr === null && fold.trainTrades === 0));
  assert.deepEqual(result.sensitivity.map((entry) => entry.maxStopAtr), [null]);
});
