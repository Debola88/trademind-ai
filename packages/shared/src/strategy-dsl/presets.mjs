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

const LIBRARY_PRESETS = [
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
];

// The platform's two official strategies, written in the same rule format as
// any user strategy so they can be copied, edited, tested and run like one.
// They follow the hand-coded originals (strategy/trend-pullback.mjs and
// strategy/trend-trading.mjs) except where the rule format cannot express a
// detail; each summary says what differs. tests/preset-parity.test.mjs checks
// how closely their entries agree with the originals.
const OFFICIAL_PRESETS = [
  {
    id: "official-trend-pullback",
    name: "Trend pullback (official)",
    official: true,
    summary:
      "The platform's main strategy. Daily trend from the 50 and 200 EMAs; on the hourly chart, price must have touched the 20 EMA within the last five candles and close back beyond it, in the trend's direction. Stop 0.25 ATR beyond the low (or high) of the last five candles, skipped if wider than 2 ATR. Differs from the original in one way: the target is a flat 2R rather than the nearest daily swing capped at 2R.",
    historicalResult: { tested: false },
    definition: {
      meta: { name: "Trend pullback (official)", description: "Daily 50/200 EMA trend; hourly 20 EMA pullback; 2R target." },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        low: { type: "price", field: "low" },
        high: { type: "price", field: "high" },
        ema20: { type: "ema", period: 20 },
        dailyClose: { type: "price", field: "close", timeframe: "D1" },
        dailyEma50: { type: "ema", period: 50, timeframe: "D1" },
        dailyEma200: { type: "ema", period: 200, timeframe: "D1" },
        recentLow: { type: "lowest", period: 5, source: "low" },
        recentHigh: { type: "highest", period: 5, source: "high" },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "dailyClose", right: "dailyEma200" },
            { op: ">", left: "dailyEma50", right: "dailyEma200" },
            { any: [0, 1, 2, 3, 4].map((offset) => ({ op: "<=", left: { series: "low", offset }, right: { series: "ema20", offset } })) },
            { op: ">", left: "close", right: "ema20" },
            { op: ">", left: "close", right: { series: "close", offset: 1 } },
          ],
        },
        short: {
          all: [
            { op: "<", left: "dailyClose", right: "dailyEma200" },
            { op: "<", left: "dailyEma50", right: "dailyEma200" },
            { any: [0, 1, 2, 3, 4].map((offset) => ({ op: ">=", left: { series: "high", offset }, right: { series: "ema20", offset } })) },
            { op: "<", left: "close", right: "ema20" },
            { op: "<", left: "close", right: { series: "close", offset: 1 } },
          ],
        },
      },
      stop: { type: "swing", longSeries: "recentLow", shortSeries: "recentHigh", bufferAtr: 0.25, maxStopAtr: 2 },
      target: { type: "rr", r: 2 },
      filters: { minRewardRisk: 1.5 },
    },
  },
  {
    id: "official-trend-trading",
    name: "Trend trading (official)",
    official: true,
    summary:
      "Momentum in the daily trend's direction. Hourly close beyond the 20 EMA, 20 EMA beyond the 50 EMA, RSI(14) on the right side of 50, and the stochastic %K above %D and rising (mirrored for sells). Stop 0.25 ATR beyond the low (or high) of the last ten candles, skipped if wider than 2 ATR; 2R target; closes early if the opposite setup appears.",
    historicalResult: { tested: false },
    definition: {
      meta: { name: "Trend trading (official)", description: "Daily trend; hourly EMA, RSI and stochastic momentum; 2R target." },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        ema20: { type: "ema", period: 20 },
        ema50: { type: "ema", period: 50 },
        rsi14: { type: "rsi", period: 14 },
        stochK: { type: "stochastic", kPeriod: 14, dPeriod: 3, output: "k" },
        stochD: { type: "stochastic", kPeriod: 14, dPeriod: 3, output: "d" },
        dailyClose: { type: "price", field: "close", timeframe: "D1" },
        dailyEma50: { type: "ema", period: 50, timeframe: "D1" },
        dailyEma200: { type: "ema", period: 200, timeframe: "D1" },
        recentLow: { type: "lowest", period: 10, source: "low" },
        recentHigh: { type: "highest", period: 10, source: "high" },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "dailyClose", right: "dailyEma200" },
            { op: ">", left: "dailyEma50", right: "dailyEma200" },
            { op: ">", left: "close", right: "ema20" },
            { op: ">", left: "ema20", right: "ema50" },
            { op: ">=", left: "rsi14", right: 50 },
            { op: ">=", left: "stochK", right: "stochD" },
            { op: ">=", left: "stochK", right: { series: "stochK", offset: 1 } },
          ],
        },
        short: {
          all: [
            { op: "<", left: "dailyClose", right: "dailyEma200" },
            { op: "<", left: "dailyEma50", right: "dailyEma200" },
            { op: "<", left: "close", right: "ema20" },
            { op: "<", left: "ema20", right: "ema50" },
            { op: "<=", left: "rsi14", right: 50 },
            { op: "<=", left: "stochK", right: "stochD" },
            { op: "<=", left: "stochK", right: { series: "stochK", offset: 1 } },
          ],
        },
      },
      stop: { type: "swing", longSeries: "recentLow", shortSeries: "recentHigh", bufferAtr: 0.25, maxStopAtr: 2 },
      target: { type: "rr", r: 2 },
      exits: {
        long: [{ all: [{ op: "<", left: "close", right: "ema20" }, { op: "<", left: "ema20", right: "ema50" }] }],
        short: [{ all: [{ op: ">", left: "close", right: "ema20" }, { op: ">", left: "ema20", right: "ema50" }] }],
      },
    },
  },
];

export const STRATEGY_PRESETS = Object.freeze([...OFFICIAL_PRESETS, ...LIBRARY_PRESETS]);

/**
 * Pro-only presets as the browser sees them: name, a general description and
 * the tested result, but NOT their rules. The rules live in pro-presets.mjs,
 * which only the server imports, and reach the browser only for Pro accounts
 * (GET /api/tester/presets/:id). Keep these in step with pro-presets.mjs.
 */
export const PRO_PRESET_LISTING = Object.freeze([
  {
    "id": "rsi2-index-pullback",
    "name": "RSI(2) index pullback",
    "plan": "pro",
    "summary": "Daily, long only, for stock indices. Short-term mean reversion from Connors and Alvarez's research: it buys sharp pullbacks inside a long-term uptrend and sells into the bounce. Small wins often, full stops rarely. The full rules and the markets it works best on unlock with Pro.",
    "historicalResult": {
      "tested": true,
      "period": "Daily Jan 2024 to Nov 2026, 6 indices",
      "outOfSampleTrades": 195,
      "avgR": 0.114,
      "ciLowR": 0.059,
      "ciHighR": 0.168,
      "winRatePct": 72.8,
      "profitFactor": 2.17,
      "passedGate": true
    }
  },
  {
    "id": "daily-pullback-hourly-frequent",
    "name": "Daily pullback, hourly entry (frequent)",
    "plan": "pro",
    "summary": "Hourly entries, long only, for stock indices. It buys short pullbacks inside a daily uptrend, timed on the hourly chart, and sells into the bounce. About 88 trades per 100 days with a high win rate but small wins; start at 0.5% risk. The full rules and the markets it works best on unlock with Pro.",
    "historicalResult": {
      "tested": true,
      "period": "Hourly Jun 2025 to Dec 2026, 6 indices",
      "outOfSampleTrades": 447,
      "avgR": 0.055,
      "ciLowR": 0.002,
      "ciHighR": 0.108,
      "winRatePct": 71.1,
      "profitFactor": 1.27,
      "passedGate": true
    }
  },
  {
    "id": "daily-pullback-hourly-sturdier",
    "name": "Daily pullback, hourly entry (sturdier)",
    "plan": "pro",
    "summary": "Hourly entries, long only, for stock indices. Like the frequent version but more selective: about 62 trades per 100 days with a sturdier edge; start at 0.5% risk. The full rules and the markets it works best on unlock with Pro.",
    "historicalResult": {
      "tested": true,
      "period": "Hourly Jun 2025 to Dec 2026, 6 indices",
      "outOfSampleTrades": 318,
      "avgR": 0.059,
      "ciLowR": 0.005,
      "ciHighR": 0.113,
      "winRatePct": 73.9,
      "profitFactor": 1.35,
      "passedGate": true
    }
  },
  {
    "id": "rsi2-index-pullback-standard",
    "name": "RSI(2) index pullback (standard)",
    "plan": "pro",
    "summary": "Daily, long only, for stock indices. A refined version of the RSI(2) pullback: it buys sharp dips inside a long-term uptrend and now sells once the 2-period RSI has recovered, which tested better than the original exit. About 20 trades a year. Start at 1% risk. The full rules and the markets it works best on unlock with Pro.",
    "historicalResult": {
      "tested": true,
      "period": "Daily Jan 2017 to Dec 2026, US500 and NAS100",
      "outOfSampleTrades": 195,
      "avgR": 0.138,
      "ciLowR": 0.071,
      "ciHighR": 0.205,
      "winRatePct": 77.4,
      "profitFactor": 2.04,
      "passedGate": true
    }
  },
  {
    "id": "rsi2-index-pullback-calm",
    "name": "RSI(2) index pullback (calm markets)",
    "plan": "pro",
    "summary": "Daily, long only, for stock indices. The RSI(2) pullback that only trades while the market is calm, which skips falling, stressed markets: fewer trades (about 12 a year), a higher win rate and a bigger average win. Built for steady growth and for prop-firm challenges. The full rules, the markets and the risk settings unlock with Pro.",
    "historicalResult": {
      "tested": true,
      "period": "Daily Jan 2017 to Dec 2026, US500 and NAS100",
      "outOfSampleTrades": 108,
      "avgR": 0.212,
      "ciLowR": 0.136,
      "ciHighR": 0.287,
      "winRatePct": 81.5,
      "profitFactor": 3.7,
      "passedGate": true
    }
  }
]);

/** Presets only Pro accounts may load. */
export const PRO_PRESET_IDS = Object.freeze(PRO_PRESET_LISTING.map((preset) => preset.id));

export const OFFICIAL_PRESET_IDS = Object.freeze(OFFICIAL_PRESETS.map((preset) => preset.id));

export function getPreset(id) {
  return STRATEGY_PRESETS.find((preset) => preset.id === id) ?? null;
}
