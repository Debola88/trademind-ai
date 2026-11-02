// Top-down market structure strategy.
//
// A rule-based version of a top-down analysis method:
//   1. Read market structure on the weekly and daily charts from candle
//      bodies: higher highs / higher lows (bullish) or lower highs / lower
//      lows (bearish). A body close beyond the protected low (or high) flips
//      the trend.
//   2. Trade only when weekly and daily agree.
//   3. Find an area of interest inside the current daily range (between the
//      higher low and higher high for buys) where price has been rejected at
//      least three times.
//   4. Enter when an hourly engulfing candle forms in that area.
//   5. Stop beyond the area plus a buffer; target the daily higher high (lower
//      low for sells); skip setups below 1.5R measured from the real entry.
import { atr } from "./trend-pullback.mjs";
import { getSignalPlanExpiresAt } from "../trade-plan-window.mjs";

/** Bump whenever any rule or threshold in this file changes. */
export const TOP_DOWN_STRUCTURE_STRATEGY_VERSION = "top-down-structure@2026-11-02";

export const TOP_DOWN_DEFAULTS = Object.freeze({
  pivotStrength: 2,
  minZoneTouches: 3,
  zoneToleranceDailyAtr: 0.5,
  zoneLookbackDays: 120,
  stopBufferEntryAtr: 0.25,
  minRewardRisk: 1.5,
  minDailyCandles: 150,
});

const DAY_MS = 24 * 60 * 60 * 1000;

const bodyHigh = (candle) => Math.max(candle.open, candle.close);
const bodyLow = (candle) => Math.min(candle.open, candle.close);

/**
 * Groups daily candles into weeks that start on Sunday (when the FX week
 * opens). The current, unfinished week is dropped so weekly structure never
 * uses a partial candle.
 */
export function aggregateWeeklyCandles(dailyCandles) {
  const weeks = new Map();
  for (const candle of dailyCandles) {
    const time = Date.parse(candle.time);
    const day = new Date(time).getUTCDay();
    const weekStart = Date.UTC(
      new Date(time).getUTCFullYear(),
      new Date(time).getUTCMonth(),
      new Date(time).getUTCDate() - day,
    );
    const week = weeks.get(weekStart);
    if (!week) {
      weeks.set(weekStart, {
        time: new Date(weekStart).toISOString(),
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        lastDayMs: time,
      });
    } else {
      week.high = Math.max(week.high, candle.high);
      week.low = Math.min(week.low, candle.low);
      if (time >= week.lastDayMs) {
        week.close = candle.close;
        week.lastDayMs = time;
      }
    }
  }
  const sorted = [...weeks.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const last = sorted.at(-1);
  // A week is complete once its Friday candle (day 5 from Sunday) exists.
  if (last && last.lastDayMs < Date.parse(last.time) + 5 * DAY_MS) sorted.pop();
  return sorted.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
}

/**
 * Finds swing points on candle bodies: a swing high is a body high with
 * `strength` candles on each side whose body highs do not exceed it.
 */
export function findBodySwings(candles, strength = TOP_DOWN_DEFAULTS.pivotStrength) {
  const highs = [];
  const lows = [];
  for (let index = strength; index < candles.length - strength; index += 1) {
    const high = bodyHigh(candles[index]);
    const low = bodyLow(candles[index]);
    let isHigh = true;
    let isLow = true;
    for (let offset = 1; offset <= strength; offset += 1) {
      const left = candles[index - offset];
      const right = candles[index + offset];
      if (bodyHigh(left) >= high || bodyHigh(right) > high) isHigh = false;
      if (bodyLow(left) <= low || bodyLow(right) < low) isLow = false;
    }
    if (isHigh) highs.push({ index, level: high });
    if (isLow) lows.push({ index, level: low });
  }
  return { highs, lows };
}

/**
 * Reads market structure from closes against body swings, walking forward
 * one candle at a time so only swings already confirmed are used.
 *
 * Bullish: a close above the higher high makes a new higher high, and the
 * higher low moves to the last swing low before it. A close below the higher
 * low flips the market bearish (and the mirror rules apply).
 */
export function analyzeMarketStructure(candles, strength = TOP_DOWN_DEFAULTS.pivotStrength) {
  const series = analyzeStructureSeries(candles, strength);
  const last = series.at(-1);
  return last
    ? { trend: last.trend, high: last.high, low: last.low }
    : { trend: null, high: null, low: null };
}

/**
 * The same structure reading as analyzeMarketStructure, recorded after every
 * candle: entry i holds what a trader could see once candle i had closed, so
 * it is safe to use for backtesting without look-ahead.
 */
export function analyzeStructureSeries(candles, strength = TOP_DOWN_DEFAULTS.pivotStrength) {
  const { highs, lows } = findBodySwings(candles, strength);
  const output = [];
  let trend = null;
  let structureHigh = null;
  let structureLow = null;
  let highCursor = 0;
  let lowCursor = 0;
  let lastSwingHigh = null;
  let lastSwingLow = null;

  for (let index = 0; index < candles.length; index += 1) {
    // A swing at i is only known once `strength` later candles have closed.
    while (highCursor < highs.length && highs[highCursor].index + strength <= index) {
      lastSwingHigh = highs[highCursor];
      highCursor += 1;
    }
    while (lowCursor < lows.length && lows[lowCursor].index + strength <= index) {
      lastSwingLow = lows[lowCursor];
      lowCursor += 1;
    }
    if (!structureHigh && lastSwingHigh) structureHigh = lastSwingHigh;
    if (!structureLow && lastSwingLow) structureLow = lastSwingLow;
    if (!structureHigh || !structureLow) {
      output.push({ trend, high: structureHigh?.level ?? null, low: structureLow?.level ?? null });
      continue;
    }

    const close = candles[index].close;
    if (close > structureHigh.level) {
      // New higher high; the higher low is the last swing low behind it.
      trend = "BULLISH";
      structureHigh = { index, level: close };
      if (lastSwingLow && lastSwingLow.index < index) structureLow = lastSwingLow;
    } else if (close < structureLow.level) {
      trend = "BEARISH";
      structureLow = { index, level: close };
      if (lastSwingHigh && lastSwingHigh.index < index) structureHigh = lastSwingHigh;
    } else if (trend === "BULLISH" && bodyHigh(candles[index]) > structureHigh.level) {
      structureHigh = { index, level: bodyHigh(candles[index]) };
    } else if (trend === "BEARISH" && bodyLow(candles[index]) < structureLow.level) {
      structureLow = { index, level: bodyLow(candles[index]) };
    }
    output.push({ trend, high: structureHigh.level, low: structureLow.level });
  }
  return output;
}

/**
 * Groups swing levels that sit within `tolerance` of each other and returns
 * zones with at least `minTouches` rejections, nearest to `price` first.
 */
export function findAreasOfInterest(levels, { tolerance, minTouches, rangeLow, rangeHigh, price }) {
  const inside = levels
    .filter((level) => level >= rangeLow && level <= rangeHigh)
    .sort((a, b) => a - b);
  const zones = [];
  let group = [];
  for (const level of inside) {
    if (group.length > 0 && level - group[0] > tolerance) {
      if (group.length >= minTouches) zones.push(group);
      group = [];
    }
    group.push(level);
  }
  if (group.length >= minTouches) zones.push(group);
  return zones
    .map((members) => ({
      low: members[0],
      high: members.at(-1),
      touches: members.length,
    }))
    .sort(
      (a, b) =>
        Math.abs((a.low + a.high) / 2 - price) - Math.abs((b.low + b.high) / 2 - price),
    );
}

function isBullishEngulfing(previous, last) {
  return (
    previous.close < previous.open &&
    last.close > last.open &&
    last.close >= previous.open &&
    last.open <= previous.close
  );
}

function isBearishEngulfing(previous, last) {
  return (
    previous.close > previous.open &&
    last.close < last.open &&
    last.close <= previous.open &&
    last.open >= previous.close
  );
}

function wait(base, reason, extra = {}) {
  return {
    ...base,
    direction: "WAIT",
    entryMin: null,
    entryMax: null,
    stopLoss: null,
    takeProfit: null,
    riskReward: null,
    status: "Waiting",
    reason,
    ...extra,
  };
}

/**
 * Builds a top-down structure signal from closed daily and hourly candles.
 * Returns the same shape as the Trend Pullback signal so the backtest engine,
 * walk-forward runner and forward test can use either strategy.
 */
export function buildTopDownStructureSignal({
  symbol,
  dailyCandles,
  h1Candles = [],
  generatedAt = new Date().toISOString(),
  accountRiskPercent = 1,
  options = TOP_DOWN_DEFAULTS,
}) {
  const settings = { ...TOP_DOWN_DEFAULTS, ...options };
  const lastCandle = h1Candles.at(-1);
  const previousCandle = h1Candles.at(-2);
  const base = {
    symbol,
    strategyVersion: TOP_DOWN_STRUCTURE_STRATEGY_VERSION,
    trendDirection: "WAIT",
    pullbackConfirmed: false,
    pullbackEvaluated: false,
    trendTimeframe: "W1+D1",
    entryTimeframe: "H1",
    generatedAt,
    expiresAt: getSignalPlanExpiresAt(lastCandle?.time ?? generatedAt, "H1"),
    signalId: `${symbol.toUpperCase()}-TD-${Date.parse(generatedAt)}`,
    candleTime: lastCandle?.time ?? null,
    riskPercent: accountRiskPercent,
  };
  if (
    !Array.isArray(dailyCandles) ||
    dailyCandles.length < settings.minDailyCandles ||
    !lastCandle ||
    !previousCandle ||
    h1Candles.length < 15
  ) {
    return wait(base, "Not enough completed daily and hourly history for top-down structure.");
  }

  const weekly = analyzeMarketStructure(aggregateWeeklyCandles(dailyCandles), settings.pivotStrength);
  const daily = analyzeMarketStructure(dailyCandles, settings.pivotStrength);
  if (!weekly.trend || !daily.trend || weekly.trend !== daily.trend) {
    return wait(base, `Weekly structure is ${weekly.trend ?? "unclear"} and daily is ${daily.trend ?? "unclear"}; they must agree.`, {
      trendDirection: "WAIT",
    });
  }
  const isBuy = daily.trend === "BULLISH";
  const trendDirection = isBuy ? "BUY" : "SELL";

  const dailyAtr = atr(dailyCandles, 14);
  const entryAtr = atr(h1Candles, 14);
  if (!(dailyAtr > 0) || !(entryAtr > 0)) {
    return wait(base, "Volatility could not be measured.", { trendDirection });
  }

  // Areas of interest come from daily and weekly swing rejections inside the
  // current daily range: never below the higher low (or above the lower high).
  const recentDaily = dailyCandles.slice(-settings.zoneLookbackDays);
  const dailySwings = findBodySwings(recentDaily, settings.pivotStrength);
  const weeklySwings = findBodySwings(aggregateWeeklyCandles(recentDaily), settings.pivotStrength);
  const levels = isBuy
    ? [...dailySwings.lows, ...weeklySwings.lows].map((swing) => swing.level)
    : [...dailySwings.highs, ...weeklySwings.highs].map((swing) => swing.level);
  const zones = findAreasOfInterest(levels, {
    tolerance: dailyAtr * settings.zoneToleranceDailyAtr,
    minTouches: settings.minZoneTouches,
    rangeLow: daily.low,
    rangeHigh: daily.high,
    price: lastCandle.close,
  });
  const zone = zones.find((candidate) =>
    isBuy
      ? lastCandle.low <= candidate.high && lastCandle.close >= candidate.low
      : lastCandle.high >= candidate.low && lastCandle.close <= candidate.high,
  );
  if (!zone) {
    return wait(base, `${trendDirection} bias on weekly and daily, but price is not in an area of interest.`, {
      trendDirection,
    });
  }

  const engulfing = isBuy
    ? isBullishEngulfing(previousCandle, lastCandle)
    : isBearishEngulfing(previousCandle, lastCandle);
  if (!engulfing) {
    return wait(base, `Price is in the ${trendDirection === "BUY" ? "demand" : "supply"} area; waiting for an hourly engulfing candle.`, {
      trendDirection,
      pullbackConfirmed: true,
      pullbackEvaluated: true,
    });
  }

  const entry = lastCandle.close;
  const stopLoss = isBuy
    ? zone.low - entryAtr * settings.stopBufferEntryAtr
    : zone.high + entryAtr * settings.stopBufferEntryAtr;
  const takeProfit = isBuy ? daily.high : daily.low;
  const risk = Math.abs(entry - stopLoss);
  const reward = isBuy ? takeProfit - entry : entry - takeProfit;
  if (!(risk > 0) || !(reward > 0) || reward / risk < settings.minRewardRisk) {
    return wait(base, `Engulfing entry found, but the daily ${isBuy ? "higher high" : "lower low"} target is under ${settings.minRewardRisk}R away.`, {
      trendDirection,
      pullbackConfirmed: true,
      pullbackEvaluated: true,
    });
  }

  return {
    ...base,
    direction: trendDirection,
    trendDirection,
    pullbackConfirmed: true,
    pullbackEvaluated: true,
    entryMin: isBuy ? Math.max(zone.low, Math.min(lastCandle.low, entry)) : entry,
    entryMax: isBuy ? entry : Math.min(zone.high, Math.max(lastCandle.high, entry)),
    stopLoss,
    takeProfit,
    riskReward: Number((reward / risk).toFixed(2)),
    targetBasis: isBuy ? "daily higher high" : "daily lower low",
    status: "Waiting",
    reason: `Weekly and daily structure are ${isBuy ? "bullish" : "bearish"}; price rejected a ${zone.touches}-touch area of interest with an hourly engulfing candle.`,
  };
}
