// 50 EMA breakout with higher-timeframe trend, from a video strategy.
//
//   - Trend: two higher timeframes must show the same market structure
//     (higher highs/lows or lower highs/lows, read from candle bodies).
//       swing variant: weekly (main) + daily (current), entries on 1-hour
//       day variant:   4-hour (main) + 1-hour (current), entries on 15-minute
//   - Entry: an entry candle closes across the 50 EMA in the trend direction.
//   - Stop: just beyond the breakout candle (0.1 ATR past its low/high).
//     Skip the trade when that stop is wider than 1.5x the 14-candle ATR.
//   - Target: exactly 2R from the real entry (the breakout close).
//   - Early exit: an entry candle closes back across the 50 EMA.
import { atr } from "./trend-pullback.mjs";
import { aggregateWeeklyCandles, analyzeMarketStructure } from "./top-down-structure.mjs";

/** Bump whenever any rule or threshold in this file changes. */
export const EMA_BREAKOUT_STRATEGY_VERSION = "ema-breakout@2026-11-02";

export const EMA_BREAKOUT_DEFAULTS = Object.freeze({
  emaPeriod: 50,
  targetR: 2,
  maxStopAtr: 1.5,
  stopBufferAtr: 0.1,
  pivotStrength: 2,
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const EMA_BREAKOUT_VARIANTS = Object.freeze({
  swing: { entryTimeframe: "H1", entryMs: HOUR, lookback: 250 },
  day: { entryTimeframe: "M15", entryMs: 15 * MINUTE, lookback: 2000 },
});

/** EMA that returns null until a full period of values exists. */
export function emaStrict(values, period) {
  const output = Array(values.length).fill(null);
  if (values.length < period) return output;
  let average = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  output[period - 1] = average;
  const multiplier = 2 / (period + 1);
  for (let index = period; index < values.length; index += 1) {
    average = (values[index] - average) * multiplier + average;
    output[index] = average;
  }
  return output;
}

/**
 * Builds higher-timeframe candles from lower-timeframe ones (UTC-aligned
 * buckets). The last bucket is dropped unless its final candle has closed.
 */
export function aggregateCandles(candles, bucketMs, sourceMs) {
  const buckets = [];
  for (const candle of candles) {
    const time = Date.parse(candle.time);
    const start = Math.floor(time / bucketMs) * bucketMs;
    const last = buckets.at(-1);
    if (!last || last.start !== start) {
      buckets.push({
        start,
        lastMs: time,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      });
    } else {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.lastMs = time;
    }
  }
  const last = buckets.at(-1);
  if (last && last.lastMs + sourceMs < last.start + bucketMs) buckets.pop();
  return buckets.map(({ start, open, high, low, close }) => ({
    time: new Date(start).toISOString(),
    open,
    high,
    low,
    close,
  }));
}

/** True when the latest entry candle closed back across the 50 EMA against the trade. */
export function emaBreakoutExitTriggered(entryCandles, direction, period = EMA_BREAKOUT_DEFAULTS.emaPeriod) {
  const series = emaStrict(entryCandles.map((candle) => candle.close), period);
  const value = series.at(-1);
  const close = entryCandles.at(-1)?.close;
  if (value == null || close == null) return false;
  return direction === "BUY" ? close < value : close > value;
}

function trendCandles(variant, dailyCandles, entryCandles) {
  if (variant === "swing") {
    return { main: aggregateWeeklyCandles(dailyCandles), current: dailyCandles, labels: ["weekly", "daily"] };
  }
  const entryMs = EMA_BREAKOUT_VARIANTS.day.entryMs;
  return {
    main: aggregateCandles(entryCandles, 4 * HOUR, entryMs),
    current: aggregateCandles(entryCandles, HOUR, entryMs),
    labels: ["4-hour", "1-hour"],
  };
}

/**
 * Builds a 50 EMA breakout signal. Returns the same shape as the other
 * strategies so the backtest engine and walk-forward runner can use it.
 */
export function buildEmaBreakoutSignal({
  symbol,
  variant = "swing",
  dailyCandles = [],
  entryCandles = [],
  generatedAt = new Date().toISOString(),
  accountRiskPercent = 1,
  options = EMA_BREAKOUT_DEFAULTS,
}) {
  const settings = { ...EMA_BREAKOUT_DEFAULTS, ...options };
  const config = EMA_BREAKOUT_VARIANTS[variant];
  if (!config) throw new Error(`Unknown EMA breakout variant: ${variant}`);
  const lastCandle = entryCandles.at(-1);
  const previousCandle = entryCandles.at(-2);
  const base = {
    symbol,
    strategyVersion: `${EMA_BREAKOUT_STRATEGY_VERSION}/${variant}`,
    trendDirection: "WAIT",
    pullbackConfirmed: false,
    pullbackEvaluated: false,
    trendTimeframe: variant === "swing" ? "W1+D1" : "H4+H1",
    entryTimeframe: config.entryTimeframe,
    generatedAt,
    expiresAt: new Date(
      Date.parse(lastCandle?.time ?? generatedAt) + 2 * config.entryMs,
    ).toISOString(),
    signalId: `${symbol.toUpperCase()}-EMA-${Date.parse(generatedAt)}`,
    candleTime: lastCandle?.time ?? null,
    riskPercent: accountRiskPercent,
    direction: "WAIT",
    entryMin: null,
    entryMax: null,
    stopLoss: null,
    takeProfit: null,
    riskReward: null,
    status: "Waiting",
  };
  const closes = entryCandles.map((candle) => candle.close);
  const emaSeries = emaStrict(closes, settings.emaPeriod);
  const emaNow = emaSeries.at(-1);
  const emaBefore = emaSeries.at(-2);
  if (!lastCandle || !previousCandle || emaNow == null || emaBefore == null) {
    return { ...base, reason: `At least ${settings.emaPeriod + 1} entry candles are needed for the 50 EMA.` };
  }

  const { main, current, labels } = trendCandles(variant, dailyCandles, entryCandles);
  const mainTrend = analyzeMarketStructure(main, settings.pivotStrength).trend;
  const currentTrend = analyzeMarketStructure(current, settings.pivotStrength).trend;
  if (!mainTrend || !currentTrend || mainTrend !== currentTrend) {
    return {
      ...base,
      reason: `The ${labels[0]} trend is ${mainTrend ?? "unclear"} and the ${labels[1]} trend is ${currentTrend ?? "unclear"}; they must agree.`,
    };
  }
  const isBuy = mainTrend === "BULLISH";
  const trendDirection = isBuy ? "BUY" : "SELL";
  const brokeOut = isBuy
    ? previousCandle.close <= emaBefore && lastCandle.close > emaNow
    : previousCandle.close >= emaBefore && lastCandle.close < emaNow;
  if (!brokeOut) {
    return { ...base, trendDirection, reason: `${trendDirection} trend on ${labels.join(" and ")}; waiting for a close across the 50 EMA.` };
  }

  const entryAtr = atr(entryCandles, 14);
  const entry = lastCandle.close;
  const stopLoss = isBuy
    ? lastCandle.low - entryAtr * settings.stopBufferAtr
    : lastCandle.high + entryAtr * settings.stopBufferAtr;
  const risk = Math.abs(entry - stopLoss);
  if (!(entryAtr > 0) || !(risk > 0) || risk > entryAtr * settings.maxStopAtr) {
    return {
      ...base,
      trendDirection,
      pullbackEvaluated: true,
      reason: `The breakout candle is too large: its stop would exceed ${settings.maxStopAtr}x the 14-candle ATR.`,
    };
  }
  const takeProfit = isBuy ? entry + risk * settings.targetR : entry - risk * settings.targetR;
  return {
    ...base,
    direction: trendDirection,
    trendDirection,
    pullbackConfirmed: true,
    pullbackEvaluated: true,
    entryMin: isBuy ? Math.min(emaNow, entry) : entry,
    entryMax: isBuy ? entry : Math.max(emaNow, entry),
    stopLoss,
    takeProfit,
    riskReward: settings.targetR,
    targetBasis: `${settings.targetR}R fixed target`,
    reason: `${labels[0]} and ${labels[1]} structure are ${isBuy ? "bullish" : "bearish"}; the ${config.entryTimeframe} candle closed ${isBuy ? "above" : "below"} the 50 EMA.`,
  };
}
