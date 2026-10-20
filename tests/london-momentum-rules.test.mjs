import assert from "node:assert/strict";
import test from "node:test";
import { evaluateLondonMomentumRules } from "../src/lib/london-momentum-rules.mjs";
import { buildTrendPullbackSignal, identifyDailyTrend } from "../src/lib/strategy/trend-pullback.mjs";
import { runTrendPullbackBacktest } from "../src/lib/backtesting/trend-pullback-backtest.ts";

function longCandles() {
  return [
    ...Array.from({ length: 5 }, (_, index) => ({
      time: new Date(Date.UTC(2024, 0, 8, 7 + index)).toISOString(),
      open: 1.25,
      high: 1.5,
      low: 1.35,
      close: 1.2,
    })),
    {
      time: "2024-01-08T08:00:00.000Z",
      open: 1.2,
      high: 1.6,
      low: 0.9,
      close: 1.25,
    },
  ];
}

function shortCandles() {
  return [
    ...Array.from({ length: 5 }, (_, index) => ({
      time: new Date(Date.UTC(2024, 0, 8, 7 + index)).toISOString(),
      open: 1.17,
      high: 1.185,
      low: 1.0,
      close: 1.18,
    })),
    {
      time: "2024-01-08T08:00:00.000Z",
      open: 1.3,
      high: 1.5,
      low: 1.0,
      close: 1.15,
    },
  ];
}

function evaluate(candles, ema20, ema50, enabledRules) {
  return evaluateLondonMomentumRules({
    candles,
    signalIndex: candles.length - 1,
    ema20,
    ema50,
    enabledRules,
  });
}

const allRulesEnabled = [true, true, true, true, true];

test("the five enabled rules allow a qualifying long and short", () => {
  assert.equal(evaluate(longCandles(), 1.2, 1.1, allRulesEnabled).direction, "BUY");
  assert.equal(evaluate(shortCandles(), 1.2, 1.3, allRulesEnabled).direction, "SELL");
});

test("disabling each failed long rule ignores only that rule", () => {
  const cases = [
    {
      index: 0,
      candles: longCandles(),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 1,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1
          ? { ...candle, time: "2024-01-08T12:00:00.000Z" }
          : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 2,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, low: 1.31 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 3,
      candles: longCandles().map((candle, index, candles) =>
        index < candles.length - 1 ? { ...candle, low: 0.8 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 4,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, open: 1.3 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
  ];

  for (const { index, candles, ema20, ema50 } of cases) {
    assert.equal(
      evaluate(candles, ema20, ema50, allRulesEnabled).direction,
      "WAIT",
      `enabled rule ${index} should reject the long setup`,
    );
    const toggledRules = [...allRulesEnabled];
    toggledRules[index] = false;
    assert.equal(
      evaluate(candles, ema20, ema50, toggledRules).direction,
      "BUY",
      `disabled rule ${index} should not impose an alternate filter`,
    );
  }
});

test("disabling each failed short rule ignores only that rule", () => {
  const cases = [
    {
      index: 0,
      candles: shortCandles(),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 1,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1
          ? { ...candle, time: "2024-01-08T12:00:00.000Z" }
          : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 2,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, high: 1.19 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 3,
      candles: shortCandles().map((candle, index, candles) =>
        index < candles.length - 1 ? { ...candle, high: 1.6 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 4,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, open: 1.1 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
  ];

  for (const { index, candles, ema20, ema50 } of cases) {
    assert.equal(
      evaluate(candles, ema20, ema50, allRulesEnabled).direction,
      "WAIT",
      `enabled rule ${index} should reject the short setup`,
    );
    const toggledRules = [...allRulesEnabled];
    toggledRules[index] = false;
    assert.equal(
      evaluate(candles, ema20, ema50, toggledRules).direction,
      "SELL",
      `disabled rule ${index} should not impose an alternate filter`,
    );
  }
});

test("all rules disabled produces no candidate", () => {
  assert.equal(
    evaluate(longCandles(), 1.2, 1.1, [false, false, false, false, false]).direction,
    "WAIT",
  );
});

function makeDailyCandles(trend, startValue = 1.1) {
  const candles = [];
  let price = startValue;
  for (let i = 0; i < 220; i += 1) {
    price += trend === "bullish" ? 0.004 : -0.004;
    candles.push({
      time: new Date(Date.UTC(2024, 0, i + 1)).toISOString(),
      open: price,
      high: price + 0.012,
      low: price - 0.012,
      close: price + (trend === "bullish" ? 0.006 : -0.006),
    });
  }
  return candles;
}

function makeH1Candles(direction = "bullish") {
  const candles = [];
  let price = 1.2;
  for (let i = 0; i < 25; i += 1) {
    const change = direction === "bullish" ? 0.002 : -0.002;
    const open = price;
    const close = open + change;
    const high = Math.max(open, close) + 0.004;
    const low = Math.min(open, close) - 0.004;
    candles.push({ time: new Date(Date.UTC(2024, 0, 1, i)).toISOString(), open, high, low, close });
    price = close;
  }
  return candles;
}

test("daily trend classification identifies bullish and bearish regimes", () => {
  const bullish = identifyDailyTrend(makeDailyCandles("bullish", 1.08));
  const bearish = identifyDailyTrend(makeDailyCandles("bearish", 1.2));

  assert.equal(bullish.direction, "BUY");
  assert.equal(bearish.direction, "SELL");
});

test("trend-pullback signal emits BUY and SELL plans with valid zones and risk metrics", () => {
  const bullishSignal = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.09),
    h4Candles: makeH1Candles("bullish"),
    h1Candles: makeH1Candles("bullish"),
  });
  const bearishSignal = buildTrendPullbackSignal({
    symbol: "GBP/USD",
    dailyCandles: makeDailyCandles("bearish", 1.3),
    h4Candles: makeH1Candles("bearish"),
    h1Candles: makeH1Candles("bearish"),
  });

  assert.equal(bullishSignal.direction, "BUY");
  assert.ok(bullishSignal.entryMin != null && bullishSignal.entryMax != null);
  assert.ok(bullishSignal.stopLoss != null && bullishSignal.takeProfit != null);
  assert.ok(bullishSignal.riskReward > 0);

  assert.equal(bearishSignal.direction, "SELL");
  assert.ok(bearishSignal.entryMin != null && bearishSignal.entryMax != null);
  assert.ok(bearishSignal.stopLoss != null && bearishSignal.takeProfit != null);
  assert.ok(bearishSignal.riskReward > 0);
});

test("trend-pullback backtest produces a valid trade summary from historical-like data", () => {
  const dailyCandles = makeDailyCandles("bullish", 1.12);
  const hourlyCandles = [];
  let price = 1.18;

  for (let i = 0; i < 260; i += 1) {
    const open = price;
    const drift = 0.0009;
    const pullback = i % 12 === 0 ? -0.0025 : 0;
    const close = open + drift + pullback;
    const high = Math.max(open, close) + 0.0015;
    const low = Math.min(open, close) - 0.0015;
    hourlyCandles.push({
      time: new Date(Date.UTC(2024, 0, i + 1)).toISOString(),
      open,
      high,
      low,
      close,
    });
    price = close;
  }

  const result = runTrendPullbackBacktest({
    symbol: "EUR/USD",
    dailyCandles,
    hourlyCandles,
    startingBalance: 10000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
  });

  assert.ok(result.totalTrades >= 0);
  assert.ok(Array.isArray(result.trades));
  assert.equal(typeof result.winRatePct, "number");
  assert.equal(typeof result.totalReturnPct, "number");
});
