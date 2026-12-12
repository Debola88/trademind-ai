// Indicator series for the strategy interpreter.
//
// Every function takes an array of candles and returns an array of the same
// length. Entry i uses only candles 0..i, so a value is always something a
// trader could have seen once candle i closed. Warm-up entries are null.
import { analyzeStructureSeries } from "../strategy/top-down-structure.mjs";

const bodyHigh = (candle) => Math.max(candle.open, candle.close);
const bodyLow = (candle) => Math.min(candle.open, candle.close);

export function priceSeries(candles, field) {
  return candles.map((candle) => candle[field]);
}

export function smaSeries(values, period) {
  const output = Array(values.length).fill(null);
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index];
    if (index >= period) sum -= values[index - period];
    if (index >= period - 1) output[index] = sum / period;
  }
  return output;
}

export function emaSeries(values, period) {
  const output = Array(values.length).fill(null);
  if (values.length < period) return output;
  let average = values.slice(0, period).reduce((total, value) => total + value, 0) / period;
  output[period - 1] = average;
  const multiplier = 2 / (period + 1);
  for (let index = period; index < values.length; index += 1) {
    average = (values[index] - average) * multiplier + average;
    output[index] = average;
  }
  return output;
}

/** Wilder-smoothed average true range. */
export function atrSeries(candles, period) {
  const output = Array(candles.length).fill(null);
  if (candles.length < period) return output;
  const trueRange = candles.map((candle, index) =>
    index === 0
      ? candle.high - candle.low
      : Math.max(
          candle.high - candle.low,
          Math.abs(candle.high - candles[index - 1].close),
          Math.abs(candle.low - candles[index - 1].close),
        ),
  );
  let average = trueRange.slice(0, period).reduce((total, value) => total + value, 0) / period;
  output[period - 1] = average;
  for (let index = period; index < candles.length; index += 1) {
    average = (average * (period - 1) + trueRange[index]) / period;
    output[index] = average;
  }
  return output;
}

/** Wilder RSI. The first value appears at index `period`. */
export function rsiSeries(candles, period) {
  const output = Array(candles.length).fill(null);
  if (candles.length <= period) return output;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let averageGain = gain / period;
  let averageLoss = loss / period;
  const value = () =>
    averageLoss === 0 ? (averageGain === 0 ? 50 : 100) : 100 - 100 / (1 + averageGain / averageLoss);
  output[period] = value();
  for (let index = period + 1; index < candles.length; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    output[index] = value();
  }
  return output;
}

export function macdSeries(candles, { fast, slow, signal, output: line }) {
  const closes = candles.map((candle) => candle.close);
  const fastEma = emaSeries(closes, fast);
  const slowEma = emaSeries(closes, slow);
  const macdLine = closes.map((_, index) =>
    fastEma[index] === null || slowEma[index] === null ? null : fastEma[index] - slowEma[index],
  );
  // The signal line is an EMA of the MACD line, starting where it exists.
  const firstIndex = macdLine.findIndex((value) => value !== null);
  const signalLine = Array(closes.length).fill(null);
  if (firstIndex !== -1) {
    const tail = emaSeries(macdLine.slice(firstIndex), signal);
    tail.forEach((value, offset) => {
      signalLine[firstIndex + offset] = value;
    });
  }
  if (line === "signal") return signalLine;
  if (line === "histogram") {
    return macdLine.map((value, index) =>
      value === null || signalLine[index] === null ? null : value - signalLine[index],
    );
  }
  return macdLine;
}

function rollingExtreme(values, period, pick) {
  const output = Array(values.length).fill(null);
  for (let index = period - 1; index < values.length; index += 1) {
    let best = values[index];
    for (let offset = 1; offset < period; offset += 1) best = pick(best, values[index - offset]);
    output[index] = best;
  }
  return output;
}

export function highestSeries(candles, period, source) {
  return rollingExtreme(priceSeries(candles, source), period, Math.max);
}

export function lowestSeries(candles, period, source) {
  return rollingExtreme(priceSeries(candles, source), period, Math.min);
}

export function donchianSeries(candles, period, output) {
  return output === "low"
    ? lowestSeries(candles, period, "low")
    : highestSeries(candles, period, "high");
}

export function stochasticSeries(candles, { kPeriod, dPeriod, output }) {
  const highs = highestSeries(candles, kPeriod, "high");
  const lows = lowestSeries(candles, kPeriod, "low");
  const k = candles.map((candle, index) => {
    if (highs[index] === null) return null;
    const range = highs[index] - lows[index];
    return range === 0 ? 50 : ((candle.close - lows[index]) / range) * 100;
  });
  if (output === "k") return k;
  const first = k.findIndex((value) => value !== null);
  const d = Array(candles.length).fill(null);
  if (first !== -1) {
    smaSeries(k.slice(first), dPeriod).forEach((value, offset) => {
      d[first + offset] = value;
    });
  }
  return d;
}

export function bollingerSeries(candles, { period, stdDev, output }) {
  const closes = candles.map((candle) => candle.close);
  const middle = smaSeries(closes, period);
  if (output === "middle") return middle;
  return closes.map((_, index) => {
    if (middle[index] === null) return null;
    let variance = 0;
    for (let offset = 0; offset < period; offset += 1) {
      variance += (closes[index - offset] - middle[index]) ** 2;
    }
    const deviation = Math.sqrt(variance / period) * stdDev;
    return output === "upper" ? middle[index] + deviation : middle[index] - deviation;
  });
}

/**
 * Most recent confirmed swing level. A pivot at j needs `strength` candles on
 * each side and is only known at j + strength, so it never looks ahead.
 */
export function swingSeries(candles, { kind, strength = 2, basis = "body" }) {
  const output = Array(candles.length).fill(null);
  const level = (candle) =>
    kind === "high"
      ? basis === "wick" ? candle.high : bodyHigh(candle)
      : basis === "wick" ? candle.low : bodyLow(candle);
  const pivots = new Map();
  for (let index = strength; index < candles.length - strength; index += 1) {
    const value = level(candles[index]);
    let isPivot = true;
    for (let offset = 1; offset <= strength && isPivot; offset += 1) {
      const left = level(candles[index - offset]);
      const right = level(candles[index + offset]);
      isPivot = kind === "high" ? left < value && right <= value : left > value && right >= value;
    }
    if (isPivot) pivots.set(index + strength, value);
  }
  let current = null;
  for (let index = 0; index < candles.length; index += 1) {
    if (pivots.has(index)) current = pivots.get(index);
    output[index] = current;
  }
  return output;
}

/**
 * Internal bar strength: where the close sits in the candle's range, from 0
 * (closed on the low) to 1 (closed on the high). A candle with no range
 * (high = low) counts as 0.5, the middle.
 */
export function ibsSeries(candles) {
  return candles.map((candle) => {
    const range = candle.high - candle.low;
    if (!(range > 0)) return 0.5;
    return Math.min(1, Math.max(0, (candle.close - candle.low) / range));
  });
}

/** +1 bullish, -1 bearish, 0 not yet established (body-based structure). */
export function structureTrendSeries(candles, strength = 2) {
  return analyzeStructureSeries(candles, strength).map((entry) =>
    entry.trend === "BULLISH" ? 1 : entry.trend === "BEARISH" ? -1 : 0,
  );
}

/**
 * 1 when the pattern is present on the candle, else 0. A doji ignores
 * direction. Engulfing needs the previous candle, so index 0 is always 0.
 */
export function patternSeries(candles, { pattern, direction }) {
  return candles.map((candle, index) => {
    const range = candle.high - candle.low;
    const body = Math.abs(candle.close - candle.open);
    if (pattern === "doji") return range > 0 && body <= range * 0.1 ? 1 : 0;
    if (pattern === "pin_bar") {
      if (!(range > 0)) return 0;
      const upperWick = candle.high - bodyHigh(candle);
      const lowerWick = bodyLow(candle) - candle.low;
      const tail = direction === "bullish" ? lowerWick : upperWick;
      const opposite = direction === "bullish" ? upperWick : lowerWick;
      return tail >= Math.max(body, range * 0.05) * 2 && tail >= opposite * 2 ? 1 : 0;
    }
    if (index === 0) return 0;
    const previous = candles[index - 1];
    if (direction === "bullish") {
      return previous.close < previous.open &&
        candle.close > candle.open &&
        candle.close >= previous.open &&
        candle.open <= previous.close
        ? 1
        : 0;
    }
    return previous.close > previous.open &&
      candle.close < candle.open &&
      candle.close <= previous.open &&
      candle.open >= previous.close
      ? 1
      : 0;
  });
}

/** Computes one series definition over a candle array. */
export function computeSeries(definition, candles) {
  switch (definition.type) {
    case "price":
      return priceSeries(candles, definition.field);
    case "ema":
      return emaSeries(priceSeries(candles, definition.source ?? "close"), definition.period);
    case "sma":
      return smaSeries(priceSeries(candles, definition.source ?? "close"), definition.period);
    case "rsi":
      return rsiSeries(candles, definition.period);
    case "atr":
      return atrSeries(candles, definition.period);
    case "macd":
      return macdSeries(candles, { output: "line", ...definition });
    case "stochastic":
      return stochasticSeries(candles, { output: "k", ...definition });
    case "bollinger":
      return bollingerSeries(candles, { output: "middle", ...definition });
    case "donchian":
      return donchianSeries(candles, definition.period, definition.output ?? "high");
    case "highest":
      return highestSeries(candles, definition.period, definition.source ?? "high");
    case "lowest":
      return lowestSeries(candles, definition.period, definition.source ?? "low");
    case "swing":
      return swingSeries(candles, definition);
    case "structureTrend":
      return structureTrendSeries(candles, definition.strength ?? 2);
    case "pattern":
      return patternSeries(candles, definition);
    case "ibs":
      return ibsSeries(candles);
    default:
      throw new Error(`Unknown series type: ${definition.type}`);
  }
}
