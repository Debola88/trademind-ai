// Ready-made strategy definitions users can start from.
//
// `historicalResult` is the honest walk-forward outcome on Tiingo data
// (2026-11-02, see docs/validation). A preset with no result has not been
// tested; starting from one is a starting point, not a recommendation.

import { canonicalizeStrategy, validateStrategy } from "./schema.mjs";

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
  {
    id: "rsi2-index-pullback",
    name: "RSI(2) index pullback",
    // Only Pro accounts can load it (and Free accounts cannot trade indices anyway).
    plan: "pro",
    summary:
      "Daily, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). Buy at the close when price is above its 200-day average and the 2-period RSI is below 10; sell at the close once price closes above its 5-day average. Stop 3 ATR away, 10-day limit. From Connors and Alvarez's short-term mean reversion research; small wins often, full stops rarely. Run it with Max open positions 2.",
    historicalResult: {
      tested: true,
      period: "Daily Jan 2024 to Nov 2026, 6 indices",
      outOfSampleTrades: 195,
      avgR: 0.114,
      ciLowR: 0.059,
      ciHighR: 0.168,
      winRatePct: 72.8,
      profitFactor: 2.17,
      passedGate: true,
    },
    definition: {
      meta: {
        name: "RSI(2) index pullback",
        description: "Daily, long only: above the 200-day average, buy when RSI(2) is below 10; exit above the 5-day average. 3 ATR stop, 10-day limit.",
      },
      entryTimeframe: "D1",
      series: {
        close: { type: "price", field: "close" },
        sma200: { type: "sma", period: 200 },
        sma5: { type: "sma", period: 5 },
        rsi2: { type: "rsi", period: 2 },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "close", right: "sma200" },
            { op: "<", left: "rsi2", right: 10 },
          ],
        },
      },
      exits: { long: [{ op: ">", left: "close", right: "sma5" }] },
      stop: { type: "atr", multiple: 3 },
      target: { type: "none" },
      timeStopCandles: 10,
      risk: { riskPercent: 1 },
    },
  },
  {
    id: "daily-pullback-hourly-frequent",
    name: "Daily pullback, hourly entry (frequent)",
    // Pro only, like RSI(2): its edge is thin and it trades indices.
    plan: "pro",
    summary:
      "Hourly entries, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). When the daily close is above its 200-day average and the daily 2-period RSI is below 35 (a pullback in an uptrend), buy once the hourly 2-period RSI drops below 20; sell when the hourly close gets back above the daily 5-day average. Stop 6 ATR away, 72-hour limit. About 88 trades per 100 days with a high win rate but small wins: the edge is thin, so check your broker's spreads and start at 0.5% risk. Run it with Max open positions 4 to 6.",
    historicalResult: {
      tested: true,
      period: "Hourly Jun 2025 to Dec 2026, 6 indices",
      outOfSampleTrades: 447,
      avgR: 0.055,
      ciLowR: 0.002,
      ciHighR: 0.108,
      winRatePct: 71.1,
      profitFactor: 1.27,
      passedGate: true,
    },
    definition: {
      meta: {
        name: "Daily pullback, hourly entry (frequent)",
        description: "Daily uptrend that pulled back (daily RSI(2) below 35): buy when hourly RSI(2) is below 20; exit above the daily 5-day average. 6 ATR stop, 72-hour limit.",
      },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        rsi2: { type: "rsi", period: 2 },
        dclose: { type: "price", field: "close", timeframe: "D1" },
        dsma200: { type: "sma", period: 200, timeframe: "D1" },
        drsi2: { type: "rsi", period: 2, timeframe: "D1" },
        dsma5: { type: "sma", period: 5, timeframe: "D1" },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "dclose", right: "dsma200" },
            { op: "<", left: "drsi2", right: 35 },
            { op: "<", left: "rsi2", right: 20 },
          ],
        },
      },
      exits: { long: [{ op: ">", left: "close", right: "dsma5" }] },
      stop: { type: "atr", multiple: 6 },
      target: { type: "none" },
      timeStopCandles: 72,
      risk: { riskPercent: 0.5 },
    },
  },
  {
    id: "daily-pullback-hourly-sturdier",
    name: "Daily pullback, hourly entry (sturdier)",
    // Pro only, like RSI(2): its edge is thin and it trades indices.
    plan: "pro",
    summary:
      "Hourly entries, long only, for stock indices (US500, NAS100, US30, GER40, UK100, JP225). When the daily close is above its 200-day average and the daily 2-period RSI is below 35 (a pullback in an uptrend), buy once the hourly 2-period RSI drops below 10; sell when the hourly close gets back above the daily 5-day average. Stop 8 ATR away, 72-hour limit. About 62 trades per 100 days, fewer than the frequent version but with a sturdier edge. Start at 0.5% risk and run it with Max open positions 4 to 6.",
    historicalResult: {
      tested: true,
      period: "Hourly Jun 2025 to Dec 2026, 6 indices",
      outOfSampleTrades: 318,
      avgR: 0.059,
      ciLowR: 0.005,
      ciHighR: 0.113,
      winRatePct: 73.9,
      profitFactor: 1.35,
      passedGate: true,
    },
    definition: {
      meta: {
        name: "Daily pullback, hourly entry (sturdier)",
        description: "Daily uptrend that pulled back (daily RSI(2) below 35): buy when hourly RSI(2) is below 10; exit above the daily 5-day average. 8 ATR stop, 72-hour limit.",
      },
      entryTimeframe: "H1",
      series: {
        close: { type: "price", field: "close" },
        rsi2: { type: "rsi", period: 2 },
        dclose: { type: "price", field: "close", timeframe: "D1" },
        dsma200: { type: "sma", period: 200, timeframe: "D1" },
        drsi2: { type: "rsi", period: 2, timeframe: "D1" },
        dsma5: { type: "sma", period: 5, timeframe: "D1" },
      },
      entry: {
        long: {
          all: [
            { op: ">", left: "dclose", right: "dsma200" },
            { op: "<", left: "drsi2", right: 35 },
            { op: "<", left: "rsi2", right: 10 },
          ],
        },
      },
      exits: { long: [{ op: ">", left: "close", right: "dsma5" }] },
      stop: { type: "atr", multiple: 8 },
      target: { type: "none" },
      timeStopCandles: 72,
      risk: { riskPercent: 0.5 },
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

export const OFFICIAL_PRESET_IDS = Object.freeze(OFFICIAL_PRESETS.map((preset) => preset.id));

/** Presets only Pro accounts may load. */
export const PRO_PRESET_IDS = Object.freeze(STRATEGY_PRESETS.filter((preset) => preset.plan === "pro").map((preset) => preset.id));

/** The rules of a definition, without its name and description, in a stable text form. */
function rulesKey(definition) {
  const { meta: _meta, ...rules } = definition;
  return canonicalizeStrategy(rules);
}

// Keyed on the validated form (defaults filled in), the same form incoming rules are compared in.
const PRO_PRESETS_BY_RULES = new Map(
  STRATEGY_PRESETS.filter((preset) => preset.plan === "pro").map((preset) => [rulesKey(validateStrategy(preset.definition).definition), preset]),
);

/**
 * Why an account on `planId` may not use these rules, or null when it may.
 * Rules identical to a Pro-only preset (whatever their name) need Pro.
 */
export function presetPlanBlock(planId, definition) {
  if (planId === "pro") return null;
  const checked = validateStrategy(definition);
  if (!checked.valid) return null;
  const preset = PRO_PRESETS_BY_RULES.get(rulesKey(checked.definition));
  return preset ? `"${preset.name}" is part of the Pro plan. Upgrade to Pro to test, save or run it.` : null;
}

export function getPreset(id) {
  return STRATEGY_PRESETS.find((preset) => preset.id === id) ?? null;
}
