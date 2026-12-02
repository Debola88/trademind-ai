import { getInstrument } from "../instruments/registry.mjs";
import { getSignalPlanExpiresAt } from "../trade-plan-window.mjs";

/**
 * Identifies the exact rule set that produced a logged signal. Bump this
 * whenever any rule, period, buffer or threshold in this file changes, so
 * forward-test results from different rule sets are never mixed together.
 */
export const TREND_PULLBACK_STRATEGY_VERSION = "trend-pullback@2026-11-02.2";

// A trade plan is valid for two entry candles after the signal candle, the same
// window the signal log uses to score outcomes.
function planExpiresAt(entryCandles, timeframe, generatedAt) {
  const anchor = Array.isArray(entryCandles) && entryCandles.length > 0
    ? entryCandles.at(-1).time
    : generatedAt;
  return getSignalPlanExpiresAt(anchor, timeframe === "H4" ? "H4" : "H1");
}

export function ema(values, period) {
  if (!Array.isArray(values) || values.length === 0) {
    return [];
  }

  const usablePeriod = Math.min(period, values.length);
  if (usablePeriod <= 1) {
    return [...values];
  }

  const output = Array(values.length).fill(null);
  const multiplier = 2 / (usablePeriod + 1);
  let average = values
    .slice(0, usablePeriod)
    .reduce((sum, value) => sum + value, 0) / usablePeriod;

  for (let index = 0; index < values.length; index += 1) {
    if (index < usablePeriod - 1) {
      output[index] = null;
      continue;
    }
    if (index === usablePeriod - 1) {
      output[index] = average;
      continue;
    }
    average = (values[index] - average) * multiplier + average;
    output[index] = average;
  }

  return output;
}

export function atr(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return 0;
  }

  const window = candles.slice(-Math.max(1, period));
  let total = 0;
  for (let index = 0; index < window.length; index += 1) {
    const candle = window[index];
    const previousClose = index === 0 ? window[0].close : window[index - 1].close;
    total += Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  }

  return total / window.length;
}

export const defaultMaxStopAtrByTimeframe = {
  H1: 2,
  H4: 2.5,
};

export function resolveMaxStopAtrByTimeframe(config = {}) {
  if (config === null) return null;
  const limits = {
    H1: config.H1 ?? defaultMaxStopAtrByTimeframe.H1,
    H4: config.H4 ?? defaultMaxStopAtrByTimeframe.H4,
  };
  if (
    ![limits.H1, limits.H4].every(
      (limit) => Number.isFinite(limit) && limit > 0 && limit <= 10,
    )
  ) {
    throw new Error("H1 and H4 maximum stop distances must be between 0 and 10 ATR.");
  }
  return limits;
}

export function identifyDailyTrend(dailyCandles) {
  if (!Array.isArray(dailyCandles) || dailyCandles.length < 200) {
    return {
      direction: "WAIT",
      reason: "Insufficient daily history for a valid trend read.",
      ema50: null,
      ema200: null,
      close: null,
    };
  }

  const closes = dailyCandles.map((candle) => candle.close);
  const ema50Series = ema(closes, 50);
  const ema200Series = ema(closes, 200);
  const ema50 = ema50Series.at(-1);
  const ema200 = ema200Series.at(-1);
  const recentClose = dailyCandles.at(-1)?.close ?? null;

  if (recentClose === null || ema50 === null || ema200 === null) {
    return {
      direction: "WAIT",
      reason: "Unable to calculate the current daily trend.",
      ema50: null,
      ema200: null,
      close: recentClose,
    };
  }

  if (recentClose > ema200 && ema50 > ema200) {
    return {
      direction: "BUY",
      reason: "Daily trend is bullish: price is above the 200 EMA and the 50 EMA is above the 200 EMA.",
      ema50,
      ema200,
      close: recentClose,
    };
  }

  if (recentClose < ema200 && ema50 < ema200) {
    return {
      direction: "SELL",
      reason: "Daily trend is bearish: price is below the 200 EMA and the 50 EMA is below the 200 EMA.",
      ema50,
      ema200,
      close: recentClose,
    };
  }

  return {
    direction: "WAIT",
    reason: "Daily trend is neutral or not strong enough to qualify for a trend-following trade.",
    ema50,
    ema200,
    close: recentClose,
  };
}

function resolveEntryTimeframe(h4Candles, h1Candles) {
  if (Array.isArray(h1Candles) && h1Candles.length >= 60) {
    return "H1";
  }
  if (Array.isArray(h4Candles) && h4Candles.length >= 60) {
    return "H4";
  }
  if (Array.isArray(h1Candles) && h1Candles.length > 0) return "H1";
  if (Array.isArray(h4Candles) && h4Candles.length > 0) return "H4";
  return "WAIT";
}

export function chooseTakeProfit({
  direction,
  entry,
  riskDistance,
  dailyCandles,
  symbol,
}) {
  if (!Number.isFinite(riskDistance) || riskDistance <= 0) {
    return {
      takeProfit: null,
      basis: null,
      reason: "The stop distance is invalid. Wait for a setup with measurable risk.",
    };
  }
  const pip = getInstrument(symbol)?.pipSize ?? (symbol.endsWith("JPY") ? 0.01 : 0.0001);
  const dailyAtr = atr(dailyCandles, 14);
  const targetBuffer = Math.max(dailyAtr * 0.1, pip * 0.5);
  const recentDaily = dailyCandles.slice(-120);
  const swingLevels = [];

  for (let index = 2; index < recentDaily.length - 2; index += 1) {
    const candle = recentDaily[index];
    const neighbors = recentDaily.slice(index - 2, index + 3);
    const isSwingHigh = neighbors.every(
      (neighbor, neighborIndex) =>
        neighborIndex === 2 || candle.high > neighbor.high,
    );
    const isSwingLow = neighbors.every(
      (neighbor, neighborIndex) =>
        neighborIndex === 2 || candle.low < neighbor.low,
    );
    if (direction === "BUY" && isSwingHigh && candle.high > entry) {
      swingLevels.push(candle.high);
    } else if (direction === "SELL" && isSwingLow && candle.low < entry) {
      swingLevels.push(candle.low);
    }
  }

  if (swingLevels.length === 0) {
    return {
      takeProfit: null,
      basis: null,
      reason: "No confirmed daily swing target is available. Wait for a structurally supported target.",
    };
  }

  const nearestSwing = direction === "BUY"
    ? Math.min(...swingLevels)
    : Math.max(...swingLevels);
  const structuralTarget = direction === "BUY"
    ? nearestSwing - targetBuffer
    : nearestSwing + targetBuffer;
  const twoRTarget = direction === "BUY"
    ? entry + riskDistance * 2
    : entry - riskDistance * 2;
  const takeProfit = direction === "BUY"
    ? Math.min(structuralTarget, twoRTarget)
    : Math.max(structuralTarget, twoRTarget);
  if (
    !Number.isFinite(takeProfit) ||
    (direction === "BUY" && takeProfit <= entry) ||
    (direction === "SELL" && takeProfit >= entry)
  ) {
    return {
      takeProfit: null,
      basis: null,
      reason: "The buffered daily swing does not leave a valid target beyond entry. Wait for more room.",
    };
  }
  const rewardRisk = Math.abs(takeProfit - entry) / riskDistance;

  if (rewardRisk < 1.5) {
    return {
      takeProfit: null,
      basis: null,
      reason: "The nearest confirmed daily swing leaves less than 1.5R of room. Wait for a better entry or a new setup.",
    };
  }

  return {
    takeProfit,
    basis: structuralTarget === takeProfit
      ? "Nearest confirmed daily swing · buffered"
      : "2R cap before daily swing",
  };
}

/**
 * @param {{
 *   symbol: string,
 *   dailyCandles: Array<{ time: string, open: number, high: number, low: number, close: number }>,
 *   h4Candles?: Array<{ time: string, open: number, high: number, low: number, close: number }>,
 *   h1Candles?: Array<{ time: string, open: number, high: number, low: number, close: number }>,
 *   generatedAt?: string,
 *   accountRiskPercent?: number,
 *   maxStopAtrByTimeframe?: { H1?: number, H4?: number },
 * }} options
 */
export function buildTrendPullbackSignal({
  symbol,
  dailyCandles,
  h4Candles = [],
  h1Candles = [],
  generatedAt = new Date().toISOString(),
  accountRiskPercent = 1,
  maxStopAtrByTimeframe,
}) {
  const trend = identifyDailyTrend(dailyCandles);
  const validationCandles = resolveEntryTimeframe(h4Candles, h1Candles);
  const maxStopAtr = resolveMaxStopAtrByTimeframe(maxStopAtrByTimeframe);
  const expiresAt = planExpiresAt(
    validationCandles === "H4" ? h4Candles : h1Candles,
    validationCandles,
    generatedAt,
  );

  if (trend.direction === "WAIT") {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: "WAIT",
      pullbackConfirmed: false,
      pullbackEvaluated: false,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: trend.reason,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const timeFrameCandles = validationCandles === "H1" ? h1Candles : h4Candles;
  if (!Array.isArray(timeFrameCandles) || timeFrameCandles.length < 60) {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: trend.direction,
      pullbackConfirmed: false,
      pullbackEvaluated: false,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: `At least 60 completed ${validationCandles} candles are required for a stable EMA20 pullback check.`,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const indicatorCandles = timeFrameCandles;
  const swingCandles = timeFrameCandles.slice(-5);
  const lastCandle = indicatorCandles.at(-1);
  const previousCandle = indicatorCandles.at(-2) ?? lastCandle;
  if (!lastCandle || !previousCandle) {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: trend.direction,
      pullbackConfirmed: false,
      pullbackEvaluated: false,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: "No completed intraday candles are available for the pullback check.",
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const ema20Series = ema(indicatorCandles.map((candle) => candle.close), 20);
  const ema20 = ema20Series.at(-1) ?? lastCandle.close;
  const recentLow = Math.min(...swingCandles.map((candle) => candle.low));
  const recentHigh = Math.max(...swingCandles.map((candle) => candle.high));
  const atrValue = atr(indicatorCandles, 14);
  const recentPullbackStart = Math.max(0, indicatorCandles.length - 5);
  const recentEmaTouches = indicatorCandles.slice(recentPullbackStart).some(
    (candle, index) => {
      const candleEma = ema20Series[recentPullbackStart + index];
      return Number.isFinite(candleEma) && (
        trend.direction === "BUY"
          ? candle.low <= candleEma
          : candle.high >= candleEma
      );
    },
  );
  const maximumStopAtr = maxStopAtr?.[validationCandles] ?? null;

  if (trend.direction === "BUY") {
    const hasPullbackConfirmation =
      recentEmaTouches &&
      lastCandle.close > ema20 &&
      lastCandle.close > previousCandle.close;

    if (!hasPullbackConfirmation) {
      return {
        symbol,
        direction: "WAIT",
        trendDirection: trend.direction,
        pullbackConfirmed: false,
        pullbackEvaluated: true,
        trendTimeframe: "D1",
        entryTimeframe: validationCandles,
        entryMin: null,
        entryMax: null,
        stopLoss: null,
        takeProfit: null,
        riskReward: null,
        status: "Waiting",
        reason: `Bullish trend is present, but the pullback is not yet confirmed on the ${validationCandles} chart.`,
        generatedAt,
        expiresAt,
        signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
        candleTime: lastCandle.time,
        riskPercent: accountRiskPercent,
      };
    }

    const entryMin = Math.max(lastCandle.low, recentLow);
    const entryMax = lastCandle.close;
    const stopLoss = recentLow - atrValue * 0.25;
    // Measure risk and reward from the price a trade can actually get: the
    // signal candle close (the next open), which is the top of the zone.
    const entry = lastCandle.close;
    const riskDistance = Math.abs(entry - stopLoss);
    if (
      !Number.isFinite(riskDistance) ||
      riskDistance <= 0 ||
      !Number.isFinite(atrValue) ||
      atrValue <= 0 ||
      (maximumStopAtr !== null && riskDistance > atrValue * maximumStopAtr)
    ) {
      return {
        symbol,
        direction: "WAIT",
        trendDirection: trend.direction,
        pullbackConfirmed: true,
        pullbackEvaluated: true,
        trendTimeframe: "D1",
        entryTimeframe: validationCandles,
        entryMin: null,
        entryMax: null,
        stopLoss: null,
        takeProfit: null,
        riskReward: null,
        status: "Waiting",
        reason: `The required stop is ${(
            riskDistance / Math.max(atrValue, Number.EPSILON)
          ).toFixed(2)} ATR, above the configured ${maximumStopAtr ?? "valid"} ATR ${validationCandles} limit or has invalid risk. Wait for a tighter setup.`,
        generatedAt,
        expiresAt,
        signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
        candleTime: lastCandle.time,
        riskPercent: accountRiskPercent,
      };
    }
    const targetPlan = chooseTakeProfit({
      direction: "BUY",
      entry,
      riskDistance,
      dailyCandles,
      symbol,
    });
    if (targetPlan.takeProfit == null) {
      return {
        symbol,
        direction: "WAIT",
        trendDirection: trend.direction,
        pullbackConfirmed: true,
        pullbackEvaluated: true,
        trendTimeframe: "D1",
        entryTimeframe: validationCandles,
        entryMin: null,
        entryMax: null,
        stopLoss: null,
        takeProfit: null,
        riskReward: null,
        status: "Waiting",
        reason: targetPlan.reason,
        generatedAt,
        expiresAt,
        signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
        candleTime: lastCandle.time,
        riskPercent: accountRiskPercent,
      };
    }
    const takeProfit = targetPlan.takeProfit;
    const riskReward = Number((Math.abs(takeProfit - entry) / riskDistance).toFixed(2));

    return {
      symbol,
      direction: "BUY",
      trendDirection: trend.direction,
      pullbackConfirmed: true,
      pullbackEvaluated: true,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin,
      entryMax,
      stopLoss,
      takeProfit,
      riskReward,
      targetBasis: targetPlan.basis,
      status: "Waiting",
      reason: `Bullish daily trend confirmed. Price pulled back into support and the latest ${validationCandles} candle closed above the pullback zone and the short-term EMA.`,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }

  const hasPullbackConfirmation =
    recentEmaTouches &&
    lastCandle.close < ema20 &&
    lastCandle.close < previousCandle.close;

  if (!hasPullbackConfirmation) {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: trend.direction,
      pullbackConfirmed: false,
      pullbackEvaluated: true,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: `Bearish trend is present, but the pullback is not yet confirmed on the ${validationCandles} chart.`,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }

  const entryMin = lastCandle.close;
  const entryMax = Math.min(lastCandle.high, recentHigh);
  const stopLoss = recentHigh + atrValue * 0.25;
  // Measure risk and reward from the executable price (the signal close).
  const entry = lastCandle.close;
  const riskDistance = Math.abs(stopLoss - entry);
  if (
    !Number.isFinite(riskDistance) ||
    riskDistance <= 0 ||
    !Number.isFinite(atrValue) ||
    atrValue <= 0 ||
    (maximumStopAtr !== null && riskDistance > atrValue * maximumStopAtr)
  ) {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: trend.direction,
      pullbackConfirmed: true,
      pullbackEvaluated: true,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: `The required stop is ${(riskDistance / Math.max(atrValue, Number.EPSILON)).toFixed(
        2,
      )} ATR, above the configured ${maximumStopAtr ?? "valid"} ATR ${validationCandles} limit or has invalid risk. Wait for a tighter setup.`,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }
  const targetPlan = chooseTakeProfit({
    direction: "SELL",
    entry,
    riskDistance,
    dailyCandles,
    symbol,
  });
  if (targetPlan.takeProfit == null) {
    return {
      symbol,
      direction: "WAIT",
      trendDirection: trend.direction,
      pullbackConfirmed: true,
      pullbackEvaluated: true,
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: targetPlan.reason,
      generatedAt,
      expiresAt,
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }
  const takeProfit = targetPlan.takeProfit;
  const riskReward = Number((Math.abs(entry - takeProfit) / riskDistance).toFixed(2));

  return {
    symbol,
    direction: "SELL",
    trendDirection: trend.direction,
    pullbackConfirmed: true,
    pullbackEvaluated: true,
    trendTimeframe: "D1",
    entryTimeframe: validationCandles,
    entryMin,
    entryMax,
    stopLoss,
    takeProfit,
    riskReward,
    targetBasis: targetPlan.basis,
    status: "Waiting",
    reason: `Bearish daily trend confirmed. Price retraced into resistance and the latest ${validationCandles} candle closed below the pullback zone and the short-term EMA.`,
    generatedAt,
    expiresAt,
    signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
    candleTime: lastCandle.time,
    riskPercent: accountRiskPercent,
  };
}

export function buildTrendPullbackSignals({
  symbol,
  dailyCandles,
  h4Candles = [],
  h1Candles = [],
  generatedAt = new Date().toISOString(),
  accountRiskPercent = 1,
}) {
  return [
    buildTrendPullbackSignal({
      symbol,
      dailyCandles,
      h4Candles,
      h1Candles,
      generatedAt,
      accountRiskPercent,
    }),
  ];
}
