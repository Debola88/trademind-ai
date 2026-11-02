import assert from "node:assert/strict";
import test from "node:test";
import { evaluateLondonMomentumRules } from "../packages/shared/src/london-momentum-rules.mjs";
import {
  buildTrendPullbackSignal,
  chooseTakeProfit,
  identifyDailyTrend,
} from "../packages/shared/src/strategy/trend-pullback.mjs";
import { buildTrendTradingSignal } from "../packages/shared/src/strategy/trend-trading.mjs";
import { validateActualEntryPrice } from "../packages/shared/src/trade-plan-window.mjs";
import { runTrendPullbackBacktest } from "../apps/web/src/lib/backtesting/trend-pullback-backtest.ts";
import {
  chooseStrategyComparisonWinner,
  summarizeStrategyComparison,
} from "../apps/web/src/lib/backtesting/strategy-comparison.ts";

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

test("EMA20 pullback can touch during the preceding five-candle window", () => {
  const candles = longCandles().map((candle) => ({ ...candle }));
  candles[candles.length - 2].low = 1.19;
  candles[candles.length - 1].low = 1.21;
  assert.equal(evaluate(candles, 1.2, 1.1, [true, true, true, false, true]).direction, "BUY");

  const short = shortCandles().map((candle) => ({ ...candle }));
  short[short.length - 2].high = 1.21;
  short[short.length - 1].high = 1.19;
  assert.equal(evaluate(short, 1.2, 1.3, [true, true, true, false, true]).direction, "SELL");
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

function addConfirmedDailySwing(candles, direction) {
  const result = candles.map((candle) => ({ ...candle }));
  const index = 210;
  const neighbors = result.slice(index - 2, index + 3);
  if (direction === "BUY") {
    result[index].high = Math.max(...neighbors.map((candle) => candle.high)) + 0.05;
  } else {
    result[index].low = Math.min(...neighbors.map((candle) => candle.low)) - 0.05;
  }
  return result;
}

function makeH1Candles(direction = "bullish") {
  const candles = [];
  let price = 1.2;
  for (let i = 0; i < 60; i += 1) {
    const change = direction === "bullish" ? 0.002 : -0.002;
    const open = price;
    const close = open + change;
    const isConfirmation = i === 59;
    const high = Math.max(open, close) + (isConfirmation && direction === "bearish" ? 0.04 : 0.004);
    const low = Math.min(open, close) - (isConfirmation && direction === "bullish" ? 0.04 : 0.004);
    candles.push({ time: new Date(Date.UTC(2024, 0, 1, i)).toISOString(), open, high, low, close });
    price = close;
  }
  return candles;
}

function makeTrendCandles(direction, count, durationMs) {
  const candles = [];
  let price = direction === "bullish" ? 1.2 : 1.4;
  for (let index = 0; index < count; index += 1) {
    const change = direction === "bullish" ? 0.0002 : -0.0002;
    const open = price;
    const close = open + change;
    candles.push({
      time: new Date(Date.UTC(2024, 0, 1) + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + 0.0001,
      low: Math.min(open, close) - 0.0001,
      close,
    });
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

test("trend trading confirms both trend directions with aligned momentum and risk levels", () => {
  const bullish = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.08),
    h1Candles: makeTrendCandles("bullish", 80, 60 * 60 * 1000),
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });
  const bearish = buildTrendTradingSignal({
    symbol: "GBP/USD",
    dailyCandles: makeDailyCandles("bearish", 1.4),
    h1Candles: makeTrendCandles("bearish", 80, 60 * 60 * 1000),
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(bullish.direction, "BUY");
  assert.equal(bullish.rsi14, 100);
  assert.ok(bullish.stopLoss < bullish.entryMin);
  assert.ok(bullish.takeProfit > bullish.entryMax);
  assert.equal(bearish.direction, "SELL");
  assert.equal(bearish.rsi14, 0);
  assert.ok(bearish.stopLoss > bearish.entryMax);
  assert.ok(bearish.takeProfit < bearish.entryMin);
});

test("trend trading waits for aligned momentum and falls back to H4 when needed", () => {
  const againstTrend = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.08),
    h1Candles: makeTrendCandles("bearish", 80, 60 * 60 * 1000),
  });
  const h4Fallback = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.08),
    h1Candles: makeTrendCandles("bullish", 30, 60 * 60 * 1000),
    h4Candles: makeTrendCandles("bullish", 80, 4 * 60 * 60 * 1000),
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(againstTrend.direction, "WAIT");
  assert.match(againstTrend.reason, /momentum do not yet confirm/i);
  assert.equal(h4Fallback.direction, "BUY");
  assert.equal(h4Fallback.entryTimeframe, "H4");
});

test("Trend Trading historical simulation opens a trade from aligned trend data", () => {
  const summary = runTrendPullbackBacktest({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.08),
    hourlyCandles: makeTrendCandles(
      "bullish",
      220 * 24,
      60 * 60 * 1000,
    ),
    strategy: "trend-trading",
    requestedDays: 7,
    startingBalance: 10_000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(summary.symbol, "EUR/USD");
  assert.ok(summary.totalTrades > 0);
});

test("trend-pullback emits directional plans only when a daily swing target is confirmed", () => {
  const bullishDaily = addConfirmedDailySwing(
    makeDailyCandles("bullish", 1.09),
    "BUY",
  );
  const bearishDaily = addConfirmedDailySwing(
    makeDailyCandles("bearish", 1.3),
    "SELL",
  );
  const bullishSignal = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles: bullishDaily,
    h4Candles: makeH1Candles("bullish"),
    h1Candles: makeH1Candles("bullish"),
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });
  const bearishSignal = buildTrendPullbackSignal({
    symbol: "GBP/USD",
    dailyCandles: bearishDaily,
    h4Candles: makeH1Candles("bearish"),
    h1Candles: makeH1Candles("bearish"),
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(bullishSignal.direction, "BUY");
  assert.equal(bullishSignal.entryTimeframe, "H1");
  assert.equal(bullishSignal.candleTime, makeH1Candles("bullish").at(-1).time);
  assert.equal(bullishSignal.trendDirection, "BUY");
  assert.equal(bullishSignal.pullbackConfirmed, true);
  assert.ok(bullishSignal.entryMin != null && bullishSignal.entryMax != null);
  assert.ok(bullishSignal.stopLoss != null && bullishSignal.takeProfit != null);
  assert.ok(bullishSignal.riskReward > 0);
  // Reward-to-risk is measured from the executable price, the signal close
  // (the top of a BUY zone), not the middle of the zone.
  const bullishEntry = makeH1Candles("bullish").at(-1).close;
  assert.equal(bullishSignal.entryMax, bullishEntry);
  assert.ok(
    Math.abs(
      bullishSignal.riskReward -
        Math.abs(bullishSignal.takeProfit - bullishEntry) /
          Math.abs(bullishEntry - bullishSignal.stopLoss),
    ) < 0.01,
  );
  assert.match(bullishSignal.targetBasis, /daily swing|2R cap/);

  assert.equal(bearishSignal.direction, "SELL");
  assert.equal(bearishSignal.trendDirection, "SELL");
  assert.equal(bearishSignal.pullbackConfirmed, true);
  assert.ok(bearishSignal.entryMin != null && bearishSignal.entryMax != null);
  assert.ok(bearishSignal.stopLoss != null && bearishSignal.takeProfit != null);
  assert.ok(bearishSignal.riskReward > 0);
});

test("trend-pullback uses supplied four-hour candles when hourly data is unavailable", () => {
  const fourHourCandles = makeH1Candles("bullish").map((candle, index) => ({
    ...candle,
    time: new Date(Date.UTC(2024, 0, 1) + index * 4 * 60 * 60 * 1000).toISOString(),
  }));
  const signal = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles: addConfirmedDailySwing(
      makeDailyCandles("bullish", 1.09),
      "BUY",
    ),
    h4Candles: fourHourCandles,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(signal.entryTimeframe, "H4");
  assert.equal(signal.candleTime, fourHourCandles.at(-1).time);
  assert.equal(signal.direction, "BUY");
  assert.equal(signal.direction, "BUY");
});

test("trend-pullback falls back to sufficient four-hour history when hourly history is insufficient", () => {
  const fourHourCandles = makeH1Candles("bullish").map((candle, index) => ({
    ...candle,
    time: new Date(Date.UTC(2024, 0, 1) + index * 4 * 60 * 60 * 1000).toISOString(),
  }));
  const signal = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.09),
    h4Candles: fourHourCandles,
    h1Candles: fourHourCandles.slice(-5),
  });

  test("trend-pullback requires 60 completed candles for EMA20 pullback confirmation", () => {
    const candles = makeH1Candles("bullish");
    const shortHistory = buildTrendPullbackSignal({
      symbol: "EUR/USD",
      dailyCandles: addConfirmedDailySwing(makeDailyCandles("bullish", 1.09), "BUY"),
      h1Candles: candles.slice(-59),
    });
    assert.equal(shortHistory.direction, "WAIT");
    assert.match(shortHistory.reason, /at least 60 completed H1 candles/i);

    const delayedTouch = candles.map((candle) => ({ ...candle }));
    delayedTouch.at(-1).low = delayedTouch.at(-1).close - 0.004;
    delayedTouch.at(-2).low = delayedTouch.at(-2).close - 0.04;
    const confirmed = buildTrendPullbackSignal({
      symbol: "EUR/USD",
      dailyCandles: addConfirmedDailySwing(makeDailyCandles("bullish", 1.09), "BUY"),
      h1Candles: delayedTouch,
      maxStopAtrByTimeframe: { H1: 10, H4: 10 },
    });
    assert.equal(confirmed.direction, "BUY");
  });

  test("take profit never invents a fallback target without confirmed daily structure", () => {
    const plan = chooseTakeProfit({
      direction: "BUY",
      entry: 1.1,
      riskDistance: 0.001,
      dailyCandles: makeDailyCandles("bullish", 1.09),
      symbol: "EUR/USD",
    });
    assert.equal(plan.takeProfit, null);
    assert.match(plan.reason, /No confirmed daily swing target/);

    const invalidRisk = chooseTakeProfit({
      direction: "BUY",
      entry: 1.1,
      riskDistance: 0,
      dailyCandles: [],
      symbol: "EUR/USD",
    });
    assert.equal(invalidRisk.takeProfit, null);
    assert.match(invalidRisk.reason, /stop distance is invalid/i);
  });

  assert.equal(signal.entryTimeframe, "H4");
  assert.equal(signal.candleTime, fourHourCandles.at(-1).time);
});

test("daily trend and pullback evidence remain visible when the final direction is WAIT", () => {
  const signal = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.09),
    h1Candles: [],
  });

  assert.equal(signal.direction, "WAIT");
  assert.equal(signal.trendDirection, "BUY");
  assert.equal(signal.pullbackConfirmed, false);
  assert.equal(signal.pullbackEvaluated, false);
});

test("trend-pullback stops use the recent swing instead of distant intraday extremes", () => {
  const dailyCandles = addConfirmedDailySwing(makeDailyCandles("bullish", 1.09), "BUY");
  const hourlyCandles = makeH1Candles("bullish");
  const baseline = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: hourlyCandles,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });
  const withDistantLow = hourlyCandles.map((candle, index) =>
    index === 6 ? { ...candle, low: candle.low - 0.5 } : candle,
  );
  const revised = buildTrendPullbackSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: withDistantLow,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.equal(baseline.direction, "BUY");
  assert.equal(revised.direction, "BUY");
  assert.equal(revised.stopLoss, baseline.stopLoss);
});

test("trend-pullback rejects oversized swing stops for BUY and SELL on H1 and H4", () => {
  const scenarios = [
    { direction: "bullish", timeframe: "H1", side: "BUY", field: "low", limit: 2 },
    { direction: "bearish", timeframe: "H1", side: "SELL", field: "high", limit: 2 },
    { direction: "bullish", timeframe: "H4", side: "BUY", field: "low", limit: 2.5 },
    { direction: "bearish", timeframe: "H4", side: "SELL", field: "high", limit: 2.5 },
  ];

  for (const scenario of scenarios) {
    const source = makeH1Candles(scenario.direction).map((candle, index, candles) => {
      const time = scenario.timeframe === "H4"
        ? new Date(Date.UTC(2024, 0, 1) + index * 4 * 60 * 60 * 1000).toISOString()
        : candle.time;
      const isWideSwing = index === candles.length - 3;
      return {
        ...candle,
        time,
        ...(isWideSwing
          ? { [scenario.field]: candle[scenario.field] + (scenario.field === "low" ? -0.2 : 0.2) }
          : {}),
      };
    });
    const signal = buildTrendPullbackSignal({
      symbol: "EUR/USD",
      dailyCandles: addConfirmedDailySwing(
        makeDailyCandles(scenario.direction, scenario.direction === "bullish" ? 1.09 : 1.3),
        scenario.direction === "bullish" ? "BUY" : "SELL",
      ),
      ...(scenario.timeframe === "H1" ? { h1Candles: source } : { h4Candles: source }),
    });
    assert.equal(signal.direction, "WAIT", `${scenario.side} ${scenario.timeframe}`);
    assert.match(signal.reason, new RegExp(`required stop is .* ATR, above the configured ${scenario.limit} ATR ${scenario.timeframe} limit`));
    assert.equal(signal.stopLoss, null);
    assert.equal(signal.takeProfit, null);
  }
});

test("take profit uses the nearest confirmed daily swing and leaves a reward buffer", () => {
  const dailyCandles = Array.from({ length: 10 }, (_, index) => ({
    time: new Date(Date.UTC(2024, 0, index + 1)).toISOString(),
    open: 1.1,
    high: index === 5 ? 1.12 : 1.11,
    low: 1.09,
    close: 1.1,
  }));
  const plan = chooseTakeProfit({
    direction: "BUY",
    entry: 1.1,
    riskDistance: 0.01,
    dailyCandles,
    symbol: "EUR/USD",
  });

  assert.ok(plan.takeProfit != null);
  assert.ok(plan.takeProfit < 1.12);
  assert.ok(plan.takeProfit > 1.1 + 0.01 * 1.5);
  assert.equal(plan.basis, "Nearest confirmed daily swing · buffered");
});

test("take profit rejects a setup when nearby daily structure leaves less than 1.5R", () => {
  const dailyCandles = Array.from({ length: 10 }, (_, index) => ({
    time: new Date(Date.UTC(2024, 0, index + 1)).toISOString(),
    open: 1.1,
    high: index === 5 ? 1.103 : 1.102,
    low: 1.09,
    close: 1.1,
  }));
  const plan = chooseTakeProfit({
    direction: "BUY",
    entry: 1.1,
    riskDistance: 0.002,
    dailyCandles,
    symbol: "EUR/USD",
  });

  assert.equal(plan.takeProfit, null);
  assert.match(plan.reason, /less than 1\.5R/);
});

test("take profit returns WAIT-worthy no-target result instead of inventing a 2R target", () => {
  const dailyCandles = makeDailyCandles("bullish", 1.09);
  const plan = chooseTakeProfit({
    direction: "BUY",
    entry: 1.2,
    riskDistance: 0.01,
    dailyCandles,
    symbol: "EUR/USD",
  });

  assert.equal(plan.takeProfit, null);
  assert.equal(plan.basis, null);
  assert.match(plan.reason, /No confirmed daily swing target/);
});

test("oversized stops return WAIT and the H1/H4 ATR limits are configurable", () => {
  const dailyCandles = makeDailyCandles("bullish", 1.08);
  const ordinaryH1 = makeTrendCandles("bullish", 80, 60 * 60 * 1000);
  const wideStopH1 = ordinaryH1.map((candle, index) =>
    index === ordinaryH1.length - 3
      ? { ...candle, low: candle.low - 0.003 }
      : candle,
  );
  const defaultLimit = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: wideStopH1,
  });
  const relaxedLimit = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: wideStopH1,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });
  const wideH4 = makeTrendCandles("bullish", 80, 4 * 60 * 60 * 1000).map(
    (candle, index, candles) =>
      index === candles.length - 3
        ? { ...candle, low: candle.low - 0.003 }
        : candle,
  );
  const defaultH4Limit = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: ordinaryH1.slice(0, 30),
    h4Candles: wideH4,
  });
  const relaxedH4Limit = buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: ordinaryH1.slice(0, 30),
    h4Candles: wideH4,
    maxStopAtrByTimeframe: { H1: 2, H4: 10 },
  });
  const invalidLimit = () => buildTrendTradingSignal({
    symbol: "EUR/USD",
    dailyCandles,
    h1Candles: ordinaryH1,
    maxStopAtrByTimeframe: { H1: 11, H4: 2.5 },
  });

  assert.equal(defaultLimit.direction, "WAIT");
  assert.match(defaultLimit.reason, /above the configured .* ATR H1 limit/);
  assert.equal(relaxedLimit.direction, "BUY");
  assert.equal(defaultH4Limit.direction, "WAIT");
  assert.match(defaultH4Limit.reason, /above the configured .* ATR H4 limit/);
  assert.equal(relaxedH4Limit.direction, "BUY");
  assert.throws(invalidLimit, /between 0 and 10 ATR/);
});

test("actual MetaTrader entry must stay in-zone and preserve at least 1.5R", () => {
  const common = {
    direction: "BUY",
    entryMin: 1.1,
    entryMax: 1.11,
    stopLoss: 1.09,
    takeProfit: 1.13,
  };
  assert.equal(
    validateActualEntryPrice({ ...common, actualEntry: 1.105 }).valid,
    true,
  );
  assert.match(
    validateActualEntryPrice({ ...common, actualEntry: 1.12 }).reason,
    /outside the planned entry zone/,
  );
  assert.match(
    validateActualEntryPrice({ ...common, actualEntry: 1.11 }).reason,
    /reward-to-risk is below/,
  );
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
    requestedDays: 7,
    startingBalance: 10000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  });

  assert.ok(result.totalTrades >= 0);
  assert.ok(Array.isArray(result.trades));
  assert.equal(typeof result.winRatePct, "number");
  assert.equal(typeof result.totalReturnPct, "number");
});

test("D1 + H1 backtest walks forward inside the requested window and applies per-lot costs", () => {
  const dailyCandles = addConfirmedDailySwing(Array.from({ length: 260 }, (_, index) => {
    const close = 1.1 + index * 0.001;
    return {
      time: new Date(Date.UTC(2024, 0, 1 + index)).toISOString(),
      open: close - 0.0002,
      high: close + 0.01,
      low: close - 0.01,
      close,
    };
  }), "BUY");
  dailyCandles[210].high += 0.4;
  const hourlyCandles = [];
  let price = 1.1;
  for (let index = 0; index < 400; index += 1) {
    const open = price;
    const change = index % 12 === 9 ? -0.012 : index % 12 === 10 ? 0.015 : 0.001;
    const close = open + change;
    hourlyCandles.push({
      time: new Date(Date.UTC(2024, 8, 6) + index * 60 * 60 * 1000).toISOString(),
      open,
      high: Math.max(open, close) + 0.001,
      low: Math.min(open, close) - 0.001,
      close,
    });
    price = close;
  }

  const options = {
    symbol: "EUR/USD",
    dailyCandles,
    hourlyCandles,
    requestedDays: 5,
    startingBalance: 10_000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    maxStopAtrByTimeframe: { H1: 10, H4: 10 },
  };
  const result = runTrendPullbackBacktest(options);
  assert.ok(result.totalTrades > 0);
  assert.equal(result.outOfSampleCandleCount, 120);
  assert.ok(result.trades.every((trade) => {
    const entryIndex = hourlyCandles.findIndex((candle) => candle.time === trade.entryTime);
    return (
      entryIndex > 0 &&
      Date.parse(trade.entryTime) === Date.parse(hourlyCandles[entryIndex - 1].time) + 60 * 60 * 1000 &&
      (trade.exitTime === null || Date.parse(trade.exitTime) >= Date.parse(trade.entryTime)) &&
      trade.lots > 0 &&
      Math.abs(trade.commissionUsd - 7 * trade.lots) < 1e-8
    );
  }));
  assert.ok(result.commissionPaidUsd > 0);
  assert.equal(result.equityCurve.at(-1).time, hourlyCandles.at(-1).time);

  const futureDailyChange = {
    ...dailyCandles.at(-1),
    time: new Date(Date.UTC(2025, 0, 1)).toISOString(),
    open: 0.5,
    close: 0.5,
    high: 0.51,
    low: 0.49,
  };
  const withFutureDailyBar = runTrendPullbackBacktest({
    ...options,
    dailyCandles: [...dailyCandles, futureDailyChange],
  });
  assert.deepEqual(
    withFutureDailyBar.trades.map((trade) => [trade.entryTime, trade.direction, trade.entry]),
    result.trades.map((trade) => [trade.entryTime, trade.direction, trade.entry]),
  );
});

test("D1 + H4 backtest uses four-hour candle timing and the H4 stop limit", () => {
  const h4Candles = makeTrendCandles(
    "bullish",
    120,
    4 * 60 * 60 * 1000,
  ).map((candle, index) => ({
    ...candle,
    time: new Date(Date.UTC(2024, 7, 1) + index * 4 * 60 * 60 * 1000).toISOString(),
  }));
  const summary = runTrendPullbackBacktest({
    symbol: "EUR/USD",
    dailyCandles: makeDailyCandles("bullish", 1.08),
    hourlyCandles: h4Candles,
    entryTimeframe: "H4",
    strategy: "trend-trading",
    requestedDays: 7,
    startingBalance: 10_000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    maxStopAtrByTimeframe: { H1: 10, H4: 0.1 },
  });

  assert.equal(summary.entryTimeframe, "H4");
  assert.equal(summary.outOfSampleCandleCount, 42);
  assert.equal(summary.trades.length, 0);
});

test("strategy comparison measures net expectancy and profitable active months", () => {
  const trades = Array.from({ length: 30 }, (_, index) => ({
    result: index < 15 ? "Target" : "Stop",
    pnl: index < 15 ? 2 : -1,
    netR: index < 15 ? 0.1 : -0.05,
    time: index < 15 ? "2025-01-15T12:00:00Z" : "2025-02-15T12:00:00Z",
  }));
  const metrics = summarizeStrategyComparison(
    trades,
    [
      {
        symbol: "EUR/USD",
        points: [
          { time: "2025-01-01T00:00:00Z", value: 10000 },
          { time: "2025-02-01T00:00:00Z", value: 11000 },
          { time: "2025-03-01T00:00:00Z", value: 9900 },
        ],
      },
    ],
    10000,
    "2025-01-01T00:00:00Z",
    "2025-03-01T00:00:00Z",
  );

  assert.equal(metrics.closedTrades, 30);
  assert.equal(metrics.expectancyUsd, 0.5);
  assert.ok(Math.abs(metrics.expectancyR - 0.025) < 1e-12);
  assert.equal(metrics.profitableMonths, 1);
  assert.equal(metrics.activeMonths, 2);
  assert.equal(metrics.profitableMonthsPct, 50);
  assert.ok(metrics.maxDrawdownPct > 9.9);
});

test("strategy comparison selects only a sufficiently sampled strategy that dominates", () => {
  const trendPullback = {
    closedTrades: 40,
    expectancyR: 0.12,
    expectancyUsd: 12,
    maxDrawdownPct: 8,
    profitableMonths: 8,
    activeMonths: 10,
    profitableMonthsPct: 80,
  };
  const londonMomentum = {
    ...trendPullback,
    expectancyR: 0.08,
    expectancyUsd: 8,
    maxDrawdownPct: 10,
    profitableMonths: 7,
    profitableMonthsPct: 70,
  };

  assert.equal(
    chooseStrategyComparisonWinner(trendPullback, londonMomentum).winner,
    "Trend Pullback",
  );
  assert.equal(
    chooseStrategyComparisonWinner(
      { ...trendPullback, closedTrades: 29 },
      londonMomentum,
    ).winner,
    null,
  );
  assert.equal(
    chooseStrategyComparisonWinner(
      { ...trendPullback, maxDrawdownPct: 12 },
      londonMomentum,
    ).winner,
    null,
  );
});
