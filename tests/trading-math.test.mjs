import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateRiskBasedLotSize,
  calculatePaperTradePnl,
  calculatePaperTradeRiskUsd,
} from "../packages/shared/src/paper-trade-math.mjs";

const {
  getBacktestHistoryDays,
  resolveCandleExit,
  runLondonMomentumPullback,
  runPortfolioBacktest,
} = await import("../apps/web/src/lib/backtest-engine.ts");
const {
  calculateTechnicalIndicators,
  evaluateSignalRuleScore,
} = await import("../apps/web/src/lib/technical-signals.ts");
const { analyzeSignalWithAi } = await import(
  "../packages/shared/src/ai-signal-analysis.ts"
);
const {
  getSignalPlanExpiresAt,
  isCurrentQuoteFresh,
  evaluateTradePlanWindow,
  filterClosedCandles,
} = await import("../packages/shared/src/trade-plan-window.mjs");
const { assessMarketDataFreshness } = await import(
  "../packages/shared/src/market-data-freshness.mjs"
);

test("market data freshness accepts a recently closed candle and recent database sync", () => {
  const nowMs = Date.UTC(2026, 0, 1, 12, 20);
  const candles = [{
    time: new Date(nowMs - 20 * 60 * 1000).toISOString(),
    open: 1.1,
    high: 1.11,
    low: 1.09,
    close: 1.105,
  }];
  const freshness = assessMarketDataFreshness({
    timeframe: "15min",
    candles,
    fetchedAt: new Date(nowMs - 60 * 1000).toISOString(),
    nowMs,
  });

  assert.equal(freshness.status, "FRESH");
  assert.equal(
    freshness.latestClosedCandleCloseAt,
    new Date(nowMs - 5 * 60 * 1000).toISOString(),
  );
});

test("manual order quote must be current and cannot be future-dated", () => {
  const nowMs = Date.UTC(2026, 9, 30, 12, 0);
  assert.equal(
    isCurrentQuoteFresh(new Date(nowMs - 60_000).toISOString(), nowMs),
    true,
  );
  assert.equal(
    isCurrentQuoteFresh(new Date(nowMs - 60_001).toISOString(), nowMs),
    false,
  );
  assert.equal(
    isCurrentQuoteFresh(new Date(nowMs + 1).toISOString(), nowMs),
    false,
  );
  assert.equal(isCurrentQuoteFresh("invalid", nowMs), false);
});

test("signal outcome expiry matches the H1 or H4 entry window", () => {
  const signalTime = "2026-10-30T00:00:00.000Z";
  assert.equal(
    getSignalPlanExpiresAt(signalTime, "H1"),
    "2026-10-30T02:00:00.000Z",
  );
  assert.equal(
    getSignalPlanExpiresAt(signalTime, "H4"),
    "2026-10-30T08:00:00.000Z",
  );
  assert.throws(() => getSignalPlanExpiresAt("invalid", "H1"), /must be valid/);
});

test("market data freshness rejects old or not-yet-completed candles", () => {
  const nowMs = Date.UTC(2026, 0, 1, 12, 20);
  const stale = assessMarketDataFreshness({
    timeframe: "15min",
    candles: [{
      time: new Date(nowMs - 60 * 60 * 1000).toISOString(),
      open: 1.1,
      high: 1.11,
      low: 1.09,
      close: 1.105,
    }],
    fetchedAt: new Date(nowMs - 60 * 1000).toISOString(),
    nowMs,
  });
  const forming = assessMarketDataFreshness({
    timeframe: "1h",
    candles: [{
      time: new Date(nowMs - 30 * 60 * 1000).toISOString(),
      open: 1.1,
      high: 1.11,
      low: 1.09,
      close: 1.105,
    }],
    fetchedAt: new Date(nowMs - 60 * 1000).toISOString(),
    nowMs,
  });

  assert.equal(stale.status, "STALE");
  assert.equal(forming.status, "STALE");
  assert.equal(forming.latestClosedCandleAt, null);
});

test("market data freshness rejects an old or missing successful sync time", () => {
  const nowMs = Date.UTC(2026, 0, 1, 12, 20);
  const candles = [{
    time: new Date(nowMs - 20 * 60 * 1000).toISOString(),
    open: 1.1,
    high: 1.11,
    low: 1.09,
    close: 1.105,
  }];

  for (const fetchedAt of [
    new Date(nowMs - 31 * 60 * 1000).toISOString(),
    null,
  ]) {
    assert.equal(
      assessMarketDataFreshness({
        timeframe: "15min",
        candles,
        fetchedAt,
        nowMs,
      }).status,
      "STALE",
    );
  }
});

test("hourly plan window filters unfinished candles and activates only within its next-hour window", () => {
  const now = Date.UTC(2026, 0, 1, 11, 15);
  const candles = [
    {
      time: new Date(Date.UTC(2026, 0, 1, 10)).toISOString(),
      open: 1.1,
      high: 1.11,
      low: 1.09,
      close: 1.1,
    },
    {
      time: new Date(Date.UTC(2026, 0, 1, 11)).toISOString(),
      open: 1.1,
      high: 1.11,
      low: 1.09,
      close: 1.1,
    },
  ];

  assert.deepEqual(filterClosedCandles(candles, 60 * 60 * 1000, now), [candles[0]]);

  const monitorCandles = [{
    time: new Date(Date.UTC(2026, 0, 1, 11)).toISOString(),
    open: 1.1004,
    high: 1.1009,
    low: 1.1002,
    close: 1.1006,
  }];
  const plan = evaluateTradePlanWindow({
    direction: "BUY",
    entryMin: 1.1,
    entryMax: 1.101,
    stopLoss: 1.09,
    takeProfit: 1.12,
    validFromMs: Date.UTC(2026, 0, 1, 11),
    validUntilMs: Date.UTC(2026, 0, 1, 12),
    monitorCandles,
    nowMs: now,
  });
  assert.equal(plan.status, "READY");
  assert.equal(plan.latestPrice, 1.1006);
});

test("hourly plan waits, expires, and invalidates without recommending a late entry", () => {
  const validFromMs = Date.UTC(2026, 0, 1, 11);
  const validUntilMs = Date.UTC(2026, 0, 1, 12);
  const base = {
    direction: "BUY",
    entryMin: 1.1,
    entryMax: 1.101,
    stopLoss: 1.09,
    takeProfit: 1.12,
    validFromMs,
    validUntilMs,
  };
  const waiting = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [{
      time: new Date(validFromMs).toISOString(),
      open: 1.102,
      high: 1.103,
      low: 1.102,
      close: 1.1025,
    }],
    nowMs: validFromMs + 15 * 60 * 1000,
  });
  assert.equal(waiting.status, "MONITORING");

  const invalidated = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [{
      time: new Date(validFromMs).toISOString(),
      open: 1.1,
      high: 1.102,
      low: 1.08,
      close: 1.09,
    }],
    nowMs: validFromMs + 15 * 60 * 1000,
  });
  assert.equal(invalidated.status, "INVALIDATED");

  const expired = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [],
    nowMs: validUntilMs,
  });
  assert.equal(expired.status, "EXPIRED");
});

test("hourly plan requires a fresh monitor candle and rejects an entry already missed", () => {
  const validFromMs = Date.UTC(2026, 0, 1, 11);
  const base = {
    direction: "BUY",
    entryMin: 1.1,
    entryMax: 1.101,
    stopLoss: 1.09,
    takeProfit: 1.12,
    validFromMs,
    validUntilMs: validFromMs + 60 * 60 * 1000,
  };
  const monitorCandle = {
    time: new Date(validFromMs).toISOString(),
    open: 1.1,
    high: 1.102,
    low: 1.1005,
    close: 1.102,
  };
  const missed = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [monitorCandle],
    nowMs: validFromMs + 15 * 60 * 1000,
  });
  assert.equal(missed.status, "MISSED");

  const stale = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [monitorCandle],
    nowMs: validFromMs + 40 * 60 * 1000,
  });
  assert.equal(stale.status, "STALE");

  const missing = evaluateTradePlanWindow({
    ...base,
    monitorCandles: [],
    nowMs: validFromMs + 15 * 60 * 1000,
  });
  assert.equal(missing.status, "STALE");
});

test("hourly plan stops offering an entry when price leaves the zone", () => {
  const validFromMs = Date.UTC(2026, 0, 1, 11);
  const plan = evaluateTradePlanWindow({
    direction: "BUY",
    entryMin: 1.1,
    entryMax: 1.101,
    stopLoss: 1.09,
    takeProfit: 1.12,
    validFromMs,
    validUntilMs: validFromMs + 60 * 60 * 1000,
    monitorCandles: [
      {
        time: new Date(validFromMs).toISOString(),
        open: 1.1005,
        high: 1.1008,
        low: 1.1002,
        close: 1.1006,
      },
      {
        time: new Date(validFromMs + 15 * 60 * 1000).toISOString(),
        open: 1.1006,
        high: 1.102,
        low: 1.1004,
        close: 1.102,
      },
    ],
    nowMs: validFromMs + 30 * 60 * 1000,
  });

  assert.equal(plan.status, "MISSED");
});

test("AI review marks weak setups as monitor and strong setups as actionable", () => {
  const strongBuy = analyzeSignalWithAi({
    direction: "BUY",
    dailyTrend: "Bullish",
    pullbackDetected: "Detected",
    entryConfirmation: "Confirmed",
    riskValidation: "Passed",
    rsi14: 62,
    atr14: 0.0025,
    price: 1.1025,
    stop: 1.0995,
    target: 1.1095,
    ruleScore: 84,
  });
  assert.equal(strongBuy.verdict, "Strong Buy");
  assert.equal(strongBuy.suggestedAction, "Consider entry");
  assert.ok(strongBuy.summary.length > 0);

  const weakWait = analyzeSignalWithAi({
    direction: "WAIT",
    dailyTrend: "Neutral",
    pullbackDetected: "Not detected",
    entryConfirmation: "Waiting",
    riskValidation: "Failed",
    rsi14: 44,
    atr14: 0.001,
    price: 1.1,
    stop: 1.098,
    target: 1.106,
    ruleScore: 46,
  });
  assert.equal(weakWait.verdict, "Wait / Monitor");
  assert.equal(weakWait.suggestedAction, "Wait");
  assert.ok(weakWait.riskFlags.length > 0);
});

test("AI review never treats stale or unmonitored candles as entry confirmation", () => {
  for (const entryConfirmation of ["Stale data", "Not monitored", "Waiting"]) {
    const review = analyzeSignalWithAi({
      direction: "BUY",
      dailyTrend: "Bullish",
      pullbackDetected: "Detected",
      entryConfirmation,
      riskValidation: "Passed",
      rsi14: 62,
      atr14: 0.0025,
      price: 1.1025,
      stop: 1.0995,
      target: 1.1095,
      ruleScore: 100,
    });
    assert.notEqual(review.suggestedAction, "Consider entry");
    if (entryConfirmation === "Stale data" || entryConfirmation === "Not monitored") {
      assert.ok(review.riskFlags.some((flag) => /confirmed entry|not monitored/i.test(flag)));
    }
  }
});

test("signal rule score reports independently measured conditions", () => {
  const result = evaluateSignalRuleScore({
    direction: "WAIT",
    dailyTrend: "Bullish",
    pullbackDetected: "Not detected",
    entryConfirmation: "Stale data",
    riskValidation: "Failed",
    passed: 1,
    total: 3,
    rsi14: 55,
  });
  assert.equal(result.ruleScore, 25);
  assert.equal(result.ruleGrade, "D");
  assert.ok(result.rationale.some((reason) => /Bullish daily trend is present/.test(reason)));
  assert.ok(result.rationale.some((reason) => /pullback conditions did not pass/.test(reason)));
  assert.ok(result.rationale.some((reason) => /monitoring candles are stale/.test(reason)));
  assert.ok(result.rationale.some((reason) => /stop, target, or reward-to-risk checks failed/.test(reason)));
});

test("technical indicators calculate EMA, RSI, and ATR from candles", () => {
  const candles = Array.from({ length: 61 }, (_, index) => {
    const close = 1 + index * 0.001;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.0002,
      high: close + 0.0005,
      low: close - 0.0005,
      close,
    };
  });
  const indicators = calculateTechnicalIndicators(candles);
  assert.ok(indicators.ema20 > indicators.ema50);
  assert.ok(indicators.ema50 < candles.at(-1).close);
  assert.equal(indicators.rsi14, 100);
  assert.ok(Math.abs(indicators.atr14 - 0.0015) < 1e-10);
});

test("unfinished candles are excluded before signal indicators are calculated", () => {
  const candles = Array.from({ length: 61 }, (_, index) => {
    const close = 1.1 + index * 0.0001;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.00005,
      high: close + 0.0002,
      low: close - 0.0011,
      close,
    };
  });
  const changedUnfinished = [...candles];
  changedUnfinished[60] = {
    ...changedUnfinished[60],
    open: 9,
    high: 9,
    low: 9,
    close: 9,
  };
  const now = Date.parse(candles.at(-1).time) + 30 * 60 * 1000;
  const completed = filterClosedCandles(candles, 60 * 60 * 1000, now);
  const changedCompleted = filterClosedCandles(
    changedUnfinished,
    60 * 60 * 1000,
    now,
  );
  assert.deepEqual(changedCompleted, completed);
  assert.equal(
    calculateTechnicalIndicators(completed).ema20,
    calculateTechnicalIndicators(changedCompleted).ema20,
  );
});

test("FX P&L handles quote-currency and JPY pairs in both directions", () => {
  assert.ok(
    Math.abs(
      calculatePaperTradePnl({
        symbol: "EUR/USD",
        side: "Long",
        sizeLots: 0.5,
        entry: 1.1,
        price: 1.101,
      }) - 50,
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      calculatePaperTradePnl({
        symbol: "GBP/USD",
        side: "Short",
        sizeLots: 1,
        entry: 1.25,
        price: 1.251,
      }) + 100,
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      calculatePaperTradePnl({
        symbol: "USD/JPY",
        side: "Long",
        sizeLots: 1,
        entry: 150,
        price: 150.1,
      }) -
        66.6666666667,
    ) < 1e-8,
  );
  assert.throws(
    () =>
      calculatePaperTradePnl({
        symbol: "EUR/USD",
        side: "Long",
        sizeLots: -1,
        entry: 1.1,
        price: 1.101,
      }),
    /Invalid inputs/,
  );
});

test("risk-based paper lot sizing changes with stop distance and stays within the risk cap", () => {
  const narrowStop = calculateRiskBasedLotSize({
    symbol: "EUR/USD",
    entry: 1.1,
    stop: 1.099,
    maxRiskUsd: 100,
  });
  const wideStop = calculateRiskBasedLotSize({
    symbol: "EUR/USD",
    entry: 1.1,
    stop: 1.095,
    maxRiskUsd: 100,
  });

  assert.equal(narrowStop, 0.99);
  assert.equal(wideStop, 0.19);
  assert.notEqual(narrowStop, wideStop);
  assert.ok(
    calculatePaperTradeRiskUsd({
      symbol: "EUR/USD",
      sizeLots: wideStop,
      entry: 1.1,
      stop: 1.095,
    }) <= 100,
  );
  const jpySize = calculateRiskBasedLotSize({
    symbol: "USD/JPY",
    entry: 150,
    stop: 149.9,
    maxRiskUsd: 100,
  });
  assert.equal(jpySize, 1.5);
  assert.ok(
    calculatePaperTradeRiskUsd({
      symbol: "USD/JPY",
      sizeLots: jpySize,
      entry: 150,
      stop: 149.9,
    }) <= 100,
  );
  assert.equal(
    calculateRiskBasedLotSize({
      symbol: "USD/JPY",
      entry: 150,
      stop: 149.9,
      maxRiskUsd: 0.5,
    }),
    0,
  );
  assert.throws(
    () =>
      calculateRiskBasedLotSize({
        symbol: "EUR/USD",
        entry: 1.1,
        stop: 1.1,
        maxRiskUsd: 100,
      }),
    /Invalid inputs/,
  );
});

test("paper-trade risk calculation converts stop distance to USD", () => {
  assert.ok(
    Math.abs(
      calculatePaperTradeRiskUsd({
        symbol: "EUR/USD",
        sizeLots: 1,
        entry: 1.1,
        stop: 1.099,
      }) - 100,
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      calculatePaperTradeRiskUsd({
        symbol: "USD/JPY",
        sizeLots: 1,
        entry: 150,
        stop: 149.5,
      }) -
        333.3333333333,
    ) < 1e-8,
  );
  assert.throws(
    () =>
      calculatePaperTradeRiskUsd({
        symbol: "EUR/USD",
        sizeLots: 0,
        entry: 1.1,
        stop: 1.099,
      }),
    /Invalid inputs/,
  );
});

test("stop and target fills honor gap prices and conservative same-candle ordering", () => {
  assert.deepEqual(
    resolveCandleExit(
      "Long",
      { time: "t", open: 100, high: 103, low: 97, close: 101 },
      98,
      102,
    ),
    { exit: 98, result: "Stop" },
  );
  assert.deepEqual(
    resolveCandleExit(
      "Long",
      { time: "t", open: 96, high: 103, low: 95, close: 101 },
      98,
      102,
    ),
    { exit: 96, result: "Stop" },
  );
  assert.deepEqual(
    resolveCandleExit(
      "Short",
      { time: "t", open: 105, high: 106, low: 97, close: 99 },
      104,
      98,
    ),
    { exit: 105, result: "Stop" },
  );
  assert.equal(
    resolveCandleExit(
      "Long",
      { time: "t", open: 100, high: 101, low: 99, close: 100 },
      98,
      102,
    ),
    null,
  );
});

test("backtest periods define distinct 7-, 30-, and 90-day out-of-sample windows", () => {
  assert.deepEqual(
    [7, 30, 90].map(getBacktestHistoryDays),
    [24, 100, 300],
  );
  const candles = Array.from({ length: 3_000 }, (_, index) => {
    const close = 1.08 + index * 0.0001;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.00005,
      high: close + 0.0002,
      low: close - 0.0011,
      close,
    };
  });
  const options = {
    strategyName: "Unit test strategy",
    symbol: "EUR/USD",
    source: "synthetic unit-test candles",
    candles,
    requestedDays: 30,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, false, true, false, true],
  };
  const result = runLondonMomentumPullback(options);
  assert.deepEqual(result, runLondonMomentumPullback(options));
  assert.equal(result.inSampleCandleCount, 2_279);
  assert.equal(result.outOfSampleCandleCount, 721);
  assert.equal(result.candleCount, 721);
  assert.ok(
    Date.parse(result.holdoutAnalysis.inSample.endTime) <
      Date.parse(result.holdoutAnalysis.holdout.startTime),
  );
  assert.ok(result.trades.length > 0);
  assert.ok(result.commissionPaidUsd > 0);
  assert.ok(result.trades.every((trade) => trade.commissionUsd > 0));
  assert.ok(result.trades.some((trade) => trade.result === "Target"));
  assert.ok(result.trades.some((trade) => trade.result === "Open"));
  assert.ok(result.equityCurve.length > 2);
  assert.equal(result.equityCurve[0].value, options.startingBalance);
  assert.equal(result.equityCurve.at(-1).time, candles.at(-1).time);
  assert.ok(result.equityCurve.every((point) => Number.isFinite(point.value)));
  const openTrades = result.trades.filter((trade) => trade.result === "Open");
  assert.ok(
    Math.abs(
      result.endingBalance -
        options.startingBalance -
        result.trades.reduce((total, trade) => total + trade.pnl, 0),
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      result.endingEquity -
        result.endingBalance -
        openTrades.reduce((total, trade) => total + trade.unrealizedPnl, 0),
    ) < 1e-8,
  );
  assert.equal(result.strategyName, options.strategyName);
  assert.deepEqual(result.enabledRules, options.enabledRules);

  const sevenDayResult = runLondonMomentumPullback({
    ...options,
    candles: candles.slice(-500),
    requestedDays: 7,
  });
  assert.equal(sevenDayResult.outOfSampleCandleCount, 169);
  assert.equal(sevenDayResult.inSampleCandleCount, 331);
  assert.ok(sevenDayResult.outOfSampleCandleCount >= 60);
  assert.equal(
    sevenDayResult.outOfSampleStartTime,
    candles.at(-169).time,
  );

  const ninetyDayResult = runLondonMomentumPullback({
    ...options,
    requestedDays: 90,
  });
  assert.equal(ninetyDayResult.inSampleCandleCount, 839);
  assert.equal(ninetyDayResult.outOfSampleCandleCount, 2_161);
  assert.equal(ninetyDayResult.outOfSampleStartTime, candles.at(-2_161).time);

  const withoutCosts = runLondonMomentumPullback({
    ...options,
    spreadPips: 0,
    slippagePips: 0,
    commissionPerLotPerSideUsd: 0,
  });
  assert.ok(result.endingEquity < withoutCosts.endingEquity);
});

test("backtest engine reports average R expectancy and warns on small sample sizes", () => {
  const candles = Array.from({ length: 600 }, (_, index) => {
    const close = 1.08 + index * 0.0001;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.00005,
      high: close + 0.0002,
      low: close - 0.0011,
      close,
    };
  });
  const result = runLondonMomentumPullback({
    strategyName: "Test Strategy",
    symbol: "EUR/USD",
    source: "synthetic",
    candles,
    requestedDays: 7,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, false, true, false, true],
  });

  assert.equal(typeof result.avgR, "number");
  assert.equal(typeof result.totalTrades, "number");
  assert.equal(typeof result.closedTrades, "number");
  assert.ok(Number.isFinite(result.avgR));
  assert.equal(result.totalTrades, result.trades.length);
  assert.equal(
    result.closedTrades,
    result.trades.filter((t) => t.result !== "Open").length,
  );
  // Under 30 trades triggers the sample size warning
  if (result.closedTrades < 30) {
    assert.equal(result.sampleSizeWarning, true);
  }
});

test("extended backtest windows support multi-month and multi-year timeframes", () => {
  assert.equal(getBacktestHistoryDays(180), 258);
  assert.equal(getBacktestHistoryDays(365), 485);
  assert.equal(getBacktestHistoryDays(730), 850);
  assert.equal(getBacktestHistoryDays(1095), 1215);

  const longCandles = Array.from({ length: 2_500 }, (_, index) => {
    const close = 1.05 + Math.sin(index / 50) * 0.05;
    return {
      time: new Date(Date.UTC(2022, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.0001,
      high: close + 0.0004,
      low: close - 0.0004,
      close,
    };
  });

  const res180 = runLondonMomentumPullback({
    strategyName: "Multi-month test",
    symbol: "GBP/USD",
    source: "synthetic",
    candles: longCandles,
    requestedDays: 60,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, true, true, false, true],
  });
  assert.equal(res180.requestedDays, 60);
  assert.ok(res180.outOfSampleCandleCount >= 60);
});

test("holdout analysis separates in-sample rule training from untouched out-of-sample data", () => {
  const candles = Array.from({ length: 1_200 }, (_, index) => {
    const close = 1.1 + (index % 100) * 0.0002;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.0001,
      high: close + 0.0005,
      low: close - 0.0005,
      close,
    };
  });

  const result = runLondonMomentumPullback({
    strategyName: "Holdout test",
    symbol: "USD/JPY",
    source: "synthetic",
    candles,
    requestedDays: 14,
    startingBalance: 10_000,
    spreadPips: 0.8,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, false, true, false, true],
  });

  assert.ok(result.holdoutAnalysis);
  assert.ok(result.holdoutAnalysis.inSample);
  assert.ok(result.holdoutAnalysis.holdout);
  assert.equal(typeof result.holdoutAnalysis.holdoutRetentionPct, "number");
  assert.equal(typeof result.holdoutAnalysis.verdict, "string");
  assert.ok(result.holdoutAnalysis.inSample.candleCount > 0);
  assert.ok(result.holdoutAnalysis.holdout.candleCount > 0);
});

test("rule ablation analysis evaluates contribution of each rule", () => {
  const candles = Array.from({ length: 1_000 }, (_, index) => {
    const close = 1.2 + (index % 80) * 0.0003;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.0001,
      high: close + 0.0006,
      low: close - 0.0006,
      close,
    };
  });

  const result = runLondonMomentumPullback({
    strategyName: "Ablation test",
    symbol: "EUR/USD",
    source: "synthetic",
    candles,
    requestedDays: 20,
    startingBalance: 10_000,
    spreadPips: 0.4,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, true, true, false, true],
  });

  assert.ok(Array.isArray(result.ruleAblation));
  assert.equal(result.ruleAblation.length, 5);
  for (const item of result.ruleAblation) {
    assert.equal(typeof item.ruleIndex, "number");
    assert.equal(typeof item.ruleName, "string");
    assert.equal(typeof item.deltaReturnPct, "number");
    assert.equal(typeof item.deltaAvgR, "number");
    assert.ok(["Edge Driver", "Detrimental", "Neutral"].includes(item.impact));
  }
});

test("random-entry benchmark calculates edge over friction baseline", () => {
  const candles = Array.from({ length: 800 }, (_, index) => {
    const close = 1.08 + (index % 60) * 0.0002;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.0001,
      high: close + 0.0005,
      low: close - 0.0005,
      close,
    };
  });

  const result = runLondonMomentumPullback({
    strategyName: "Random benchmark test",
    symbol: "EUR/USD",
    source: "synthetic",
    candles,
    requestedDays: 14,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, false, true, false, true],
  });

  assert.ok(result.randomBenchmark);
  assert.equal(typeof result.randomBenchmark.tradeCount, "number");
  assert.equal(typeof result.randomBenchmark.avgR, "number");
  assert.equal(typeof result.randomBenchmark.edgeOverRandomR, "number");
  assert.ok(
    ["Significant Edge", "Marginal Edge", "No Edge (Random Noise)"].includes(
      result.randomBenchmark.verdict,
    ),
  );
});

test("portfolio backtest aggregates trades and equity across all 4 currency pairs", () => {
  const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
  const pairsData = {};
  for (const sym of pairs) {
    pairsData[sym] = Array.from({ length: 800 }, (_, index) => {
      const base = sym.endsWith("JPY") ? 140 : 1.1;
      const step = sym.endsWith("JPY") ? 0.02 : 0.0002;
      const close = base + (index % 60) * step;
      return {
        time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
        open: close - step * 0.5,
        high: close + step * 2,
        low: close - step * 2,
        close,
      };
    });
  }

  const portfolioResult = runPortfolioBacktest({
    strategyName: "London Momentum 4-Pair Portfolio",
    source: "synthetic",
    pairsData,
    requestedDays: 14,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [true, false, true, false, true],
  });

  assert.equal(portfolioResult.isPortfolio, true);
  assert.equal(portfolioResult.symbol, "ALL (4 pairs)");
  assert.ok(Array.isArray(portfolioResult.pairBreakdown));
  assert.equal(portfolioResult.pairBreakdown.length, 4);
  assert.ok(portfolioResult.trades.length >= 0);
  assert.ok(portfolioResult.equityCurve.length >= 2);
  assert.equal(typeof portfolioResult.avgR, "number");
  assert.equal(typeof portfolioResult.totalReturnPct, "number");
  assert.ok(
    Math.abs(
      portfolioResult.equityCurve.at(-1).value - portfolioResult.endingEquity,
    ) < 1e-8,
  );
  const closedTrades = portfolioResult.trades.filter((trade) => trade.result !== "Open");
  const openTrades = portfolioResult.trades.filter((trade) => trade.result === "Open");
  assert.ok(
    Math.abs(
      portfolioResult.endingBalance -
        portfolioResult.startingBalance -
        closedTrades.reduce((sum, trade) => sum + trade.pnl, 0),
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(
      portfolioResult.endingEquity -
        portfolioResult.endingBalance -
        openTrades.reduce((sum, trade) => sum + trade.unrealizedPnl, 0),
    ) < 1e-8,
  );
});

test("portfolio backtest preserves the full starting balance when no pair trades", () => {
  const pairsData = Object.fromEntries(
    ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"].map((symbol) => [
      symbol,
      Array.from({ length: 800 }, (_, index) => {
        const close = symbol.endsWith("JPY") ? 140 : 1.1;
        return {
          time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
          open: close,
          high: close + (symbol.endsWith("JPY") ? 0.01 : 0.0001),
          low: close - (symbol.endsWith("JPY") ? 0.01 : 0.0001),
          close,
        };
      }),
    ]),
  );
  const result = runPortfolioBacktest({
    strategyName: "No-trade portfolio test",
    source: "synthetic",
    pairsData,
    requestedDays: 14,
    startingBalance: 10_000,
    spreadPips: 0.5,
    slippagePips: 0.2,
    commissionPerLotPerSideUsd: 3.5,
    enabledRules: [false, false, false, false, false],
  });

  assert.equal(result.totalTrades, 0);
  assert.equal(result.startingBalance, 10_000);
  assert.equal(result.endingBalance, 10_000);
  assert.equal(result.endingEquity, 10_000);
  assert.equal(result.totalReturnPct, 0);
  assert.equal(result.equityCurve.at(-1).value, 10_000);
});
