import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  calculatePaperTradePnl,
  calculatePaperTradeRiskUsd,
} from "../src/lib/paper-trade-math.mjs";

const builtLib = process.env.TRADEMIND_TEST_BUILD_DIR;
const {
  getBacktestHistoryDays,
  resolveCandleExit,
  runLondonMomentumPullback,
} = await import(
  pathToFileURL(path.join(builtLib, "lib-backtest-engine.mjs"))
);
const { calculateTechnicalIndicators, buildTechnicalSignals } = await import(
  pathToFileURL(path.join(builtLib, "lib-technical-signals.mjs"))
);

test("technical indicators calculate EMA, RSI, and ATR from candles", () => {
  const candles = Array.from({ length: 60 }, (_, index) => {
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

test("signals and indicator calculations ignore the newest unfinished candle", () => {
  const candles = Array.from({ length: 60 }, (_, index) => {
    const close = 1.1 + index * 0.0001;
    return {
      time: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
      open: close - 0.00005,
      high: close + 0.0002,
      low: close - 0.0011,
      close,
    };
  });
  const baseline = buildTechnicalSignals({ "EUR/USD": candles });
  const changedUnfinished = [...candles];
  changedUnfinished[59] = {
    ...changedUnfinished[59],
    open: 9,
    high: 9,
    low: 9,
    close: 9,
  };
  assert.deepEqual(buildTechnicalSignals({ "EUR/USD": changedUnfinished }), baseline);
  assert.equal(
    calculateTechnicalIndicators(candles.slice(0, -1)).ema20,
    calculateTechnicalIndicators(changedUnfinished.slice(0, -1)).ema20,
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
