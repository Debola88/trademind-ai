// Ready-made strategy definitions users can start from.
//
// `historicalResult` is the honest walk-forward outcome on Tiingo data
// (2026-11-02, see docs/validation). A preset with no result has not been
// tested; starting from one is a starting point, not a recommendation.

const EMA_BREAKOUT_BASE = {
  stop: { type: "signalCandle", bufferAtr: 0.1, maxStopAtr: 1.5 },
  target: { type: "rr", r: 2 },
  exits: {
    long: [{ op: "<", left: "close", right: "ema50" }],
    short: [{ op: ">", left: "close", right: "ema50" }],
  },
};

export const STRATEGY_PRESETS = Object.freeze([
  {
    id: "ema-breakout-swing",
    name: "50 EMA breakout (swing)",
    summary:
      "Buy when an hourly candle closes above the 50 EMA while weekly and daily structure are both bullish; mirror for sells. Stop just beyond the breakout candle, 2R target, exit if price closes back across the EMA.",
    historicalResult: {
      tested: true,
      period: "Hourly Apr 2025 to Nov 2026, 4 pairs",
      outOfSampleTrades: 341,
      avgR: -0.237,
      ciLowR: -0.353,
      ciHighR: -0.12,
      winRatePct: 25.2,
      profitFactor: 0.62,
      passedGate: false,
    },
    definition: {
      meta: {
        name: "50 EMA breakout (swing)",
        description: "Weekly and daily structure agree, hourly close crosses the 50 EMA.",
      },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        ema50: { type: "ema", period: 50 },
        weeklyTrend: { type: "structureTrend", timeframe: "W1" },
        dailyTrend: { type: "structureTrend", timeframe: "D1" },
      },
      entry: {
        long: {
          all: [
            { op: "crossesAbove", left: "close", right: "ema50" },
            { op: ">", left: "weeklyTrend", right: 0 },
            { op: ">", left: "dailyTrend", right: 0 },
          ],
        },
        short: {
          all: [
            { op: "crossesBelow", left: "close", right: "ema50" },
            { op: "<", left: "weeklyTrend", right: 0 },
            { op: "<", left: "dailyTrend", right: 0 },
          ],
        },
      },
      ...EMA_BREAKOUT_BASE,
    },
  },
  {
    id: "ema-breakout-day",
    name: "50 EMA breakout (day)",
    summary:
      "The same breakout on 15-minute candles, with 4-hour and 1-hour structure as the trend filter.",
    historicalResult: {
      tested: true,
      period: "15-minute Apr 2025 to Nov 2026, EUR/USD and GBP/USD only",
      outOfSampleTrades: 949,
      avgR: -0.288,
      ciLowR: -0.353,
      ciHighR: -0.224,
      winRatePct: 26.9,
      profitFactor: 0.53,
      passedGate: false,
    },
    definition: {
      meta: {
        name: "50 EMA breakout (day)",
        description: "4-hour and 1-hour structure agree, 15-minute close crosses the 50 EMA.",
      },
      entryTimeframe: "M15",
      series: {
        close: { type: "price", field: "close" },
        ema50: { type: "ema", period: 50 },
        trend4h: { type: "structureTrend", timeframe: "H4" },
        trend1h: { type: "structureTrend", timeframe: "H1" },
      },
      entry: {
        long: {
          all: [
            { op: "crossesAbove", left: "close", right: "ema50" },
            { op: ">", left: "trend4h", right: 0 },
            { op: ">", left: "trend1h", right: 0 },
          ],
        },
        short: {
          all: [
            { op: "crossesBelow", left: "close", right: "ema50" },
            { op: "<", left: "trend4h", right: 0 },
            { op: "<", left: "trend1h", right: 0 },
          ],
        },
      },
      ...EMA_BREAKOUT_BASE,
    },
  },
  {
    id: "trend-pullback-simplified",
    name: "Trend pullback (simplified template)",
    summary:
      "Daily 50/200 EMA trend, then a pullback that touched the hourly 20 EMA within five candles and closes back above it. This is a simplified template, NOT the version tested earlier (which also used daily swing-level targets). It has not been tested.",
    historicalResult: { tested: false },
    definition: {
      meta: {
        name: "Trend pullback (simplified)",
        description: "Daily EMA trend with an hourly 20 EMA pullback entry.",
      },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        low: { type: "price", field: "low" },
        high: { type: "price", field: "high" },
        ema20: { type: "ema", period: 20 },
        dailyClose: { type: "price", field: "close", timeframe: "D1" },
        dailyEma50: { type: "ema", period: 50, timeframe: "D1" },
        dailyEma200: { type: "ema", period: 200, timeframe: "D1" },
        swingLow: { type: "swing", kind: "low", strength: 2, basis: "wick" },
        swingHigh: { type: "swing", kind: "high", strength: 2, basis: "wick" },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "dailyClose", right: "dailyEma200" },
            { op: ">", left: "dailyEma50", right: "dailyEma200" },
            {
              any: [0, 1, 2, 3, 4].map((offset) => ({
                op: "<=",
                left: { series: "low", offset },
                right: { series: "ema20", offset },
              })),
            },
            { op: ">", left: "close", right: "ema20" },
            { op: ">", left: "close", right: { series: "close", offset: 1 } },
          ],
        },
        short: {
          all: [
            { op: "<", left: "dailyClose", right: "dailyEma200" },
            { op: "<", left: "dailyEma50", right: "dailyEma200" },
            {
              any: [0, 1, 2, 3, 4].map((offset) => ({
                op: ">=",
                left: { series: "high", offset },
                right: { series: "ema20", offset },
              })),
            },
            { op: "<", left: "close", right: "ema20" },
            { op: "<", left: "close", right: { series: "close", offset: 1 } },
          ],
        },
      },
      stop: { type: "swing", longSeries: "swingLow", shortSeries: "swingHigh", bufferAtr: 0.25, maxStopAtr: 2 },
      target: { type: "rr", r: 2 },
      filters: { minRewardRisk: 1.5 },
    },
  },
]);

export function getPreset(id) {
  return STRATEGY_PRESETS.find((preset) => preset.id === id) ?? null;
}
