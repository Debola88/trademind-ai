import { getInstrument } from "../instruments/registry.mjs";
import {
  identifyDailyTrend,
  resolveMaxStopAtrByTimeframe,
} from "./trend-pullback.mjs";

function ema(values, period) {
  const seed = values.slice(0, period);
  if (seed.length < period) return null;
  let average = seed.reduce((sum, value) => sum + value, 0) / period;
  const multiplier = 2 / (period + 1);
  for (let index = period; index < values.length; index += 1) {
    average += (values[index] - average) * multiplier;
  }
  return average;
}

function rsi14(values) {
  const recent = values.slice(-15);
  const changes = recent.slice(1).map((value, index) => value - recent[index]);
  if (changes.length !== 14) return null;
  const gains = changes.reduce((sum, change) => sum + Math.max(change, 0), 0);
  const losses = changes.reduce((sum, change) => sum + Math.max(-change, 0), 0);
  if (gains === 0 && losses === 0) return 50;
  if (losses === 0) return 100;
  if (gains === 0) return 0;
  return 100 - 100 / (1 + gains / losses);
}

function stochastic(candles) {
  if (candles.length < 17) return null;
  const percentK = (window) => {
    const high = Math.max(...window.map((candle) => candle.high));
    const low = Math.min(...window.map((candle) => candle.low));
    return high === low ? 50 : ((window.at(-1).close - low) / (high - low)) * 100;
  };
  const currentK = percentK(candles.slice(-14));
  const previousK = percentK(candles.slice(-15, -1));
  const priorK = percentK(candles.slice(-16, -2));
  const priorKs = [priorK, previousK, currentK];
  return {
    k: currentK,
    previousK,
    d: priorKs.reduce((sum, value) => sum + value, 0) / priorKs.length,
  };
}

function waitingSignal({
  symbol,
  trendDirection,
  entryTimeframe,
  reason,
  generatedAt,
  candleTime,
  rsi14Value = null,
  stochasticValue = null,
  setupEvaluated = false,
}) {
  return {
    symbol,
    direction: "WAIT",
    trendDirection,
    pullbackConfirmed: false,
    pullbackEvaluated: setupEvaluated,
    trendTimeframe: "D1",
    entryTimeframe,
    entryMin: null,
    entryMax: null,
    stopLoss: null,
    takeProfit: null,
    riskReward: null,
    status: "Waiting",
    reason,
    generatedAt,
    expiresAt: new Date(Date.parse(generatedAt) + 12 * 60 * 60 * 1000).toISOString(),
    signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
    candleTime,
    riskPercent: 1,
    rsi14: rsi14Value,
    stochasticK: stochasticValue?.k ?? null,
    stochasticD: stochasticValue?.d ?? null,
  };
}

export function buildTrendTradingSignal({
  symbol,
  dailyCandles,
  h4Candles = [],
  h1Candles = [],
  generatedAt = new Date().toISOString(),
  maxStopAtrByTimeframe,
}) {
  const trend = identifyDailyTrend(dailyCandles);
  const maxStopAtr = resolveMaxStopAtrByTimeframe(maxStopAtrByTimeframe);
  const entryTimeframe = h1Candles.length >= 50
    ? "H1"
    : h4Candles.length >= 50
      ? "H4"
      : "WAIT";
  const candles = entryTimeframe === "H1" ? h1Candles : h4Candles;
  const lastCandle = candles.at(-1);
  if (trend.direction === "WAIT") {
    return waitingSignal({
      symbol,
      trendDirection: "WAIT",
      entryTimeframe,
      reason: trend.reason,
      generatedAt,
      candleTime: dailyCandles.at(-1)?.time ?? null,
    });
  }
  if (entryTimeframe === "WAIT" || candles.length < 60 || !lastCandle) {
    return waitingSignal({
      symbol,
      trendDirection: trend.direction,
      entryTimeframe,
      reason: "At least 60 completed H1 or H4 candles are required for momentum confirmation.",
      generatedAt,
      candleTime: dailyCandles.at(-1)?.time ?? null,
    });
  }

  const closes = candles.map((candle) => candle.close);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const rsi = rsi14(closes);
  const stochasticValue = stochastic(candles);
  const atrWindow = candles.slice(-15);
  const trueRanges = atrWindow.slice(1).map((candle, index) => {
    const previousClose = atrWindow[index].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  const atr = trueRanges.reduce((sum, range) => sum + range, 0) / trueRanges.length;
  if (ema20 == null || ema50 == null || rsi == null || !stochasticValue) {
    return waitingSignal({
      symbol,
      trendDirection: trend.direction,
      entryTimeframe,
      reason: "The available candles do not support the required momentum indicators.",
      generatedAt,
      candleTime: lastCandle.time,
    });
  }

  const isBuy = trend.direction === "BUY";
  const momentumConfirmed = isBuy
    ? lastCandle.close > ema20 &&
      ema20 > ema50 &&
      rsi >= 50 &&
      stochasticValue.k >= stochasticValue.d &&
      stochasticValue.k >= stochasticValue.previousK
    : lastCandle.close < ema20 &&
      ema20 < ema50 &&
      rsi <= 50 &&
      stochasticValue.k <= stochasticValue.d &&
      stochasticValue.k <= stochasticValue.previousK;
  if (!momentumConfirmed) {
    return waitingSignal({
      symbol,
      trendDirection: trend.direction,
      entryTimeframe,
      reason: `${isBuy ? "Bullish" : "Bearish"} daily trend is present, but ${entryTimeframe} EMA, RSI, and stochastic momentum do not yet confirm continuation.`,
      generatedAt,
      candleTime: lastCandle.time,
      rsi14Value: rsi,
      stochasticValue,
      setupEvaluated: true,
    });
  }

  const recent = candles.slice(-10);
  const pip = getInstrument(symbol)?.pipSize ?? (symbol.endsWith("JPY") ? 0.01 : 0.0001);
  const stopLoss = isBuy
    ? Math.min(...recent.map((candle) => candle.low)) - atr * 0.25
    : Math.max(...recent.map((candle) => candle.high)) + atr * 0.25;
  const entryMin = isBuy ? lastCandle.close - atr * 0.1 : lastCandle.close;
  const entryMax = isBuy ? lastCandle.close : lastCandle.close + atr * 0.1;
  const entry = (entryMin + entryMax) / 2;
  const riskDistance = Math.abs(entry - stopLoss);
  if (!Number.isFinite(riskDistance) || riskDistance < pip) {
    return waitingSignal({
      symbol,
      trendDirection: trend.direction,
      entryTimeframe,
      reason: "The trend signal has insufficient stop distance for a reliable risk plan.",
      generatedAt,
      candleTime: lastCandle.time,
      rsi14Value: rsi,
      stochasticValue,
    });
  }
  if (maxStopAtr && riskDistance > atr * maxStopAtr[entryTimeframe]) {
    return waitingSignal({
      symbol,
      trendDirection: trend.direction,
      entryTimeframe,
      reason: `The required stop is ${(riskDistance / atr).toFixed(
        2,
      )} ATR, above the configured ${maxStopAtr[entryTimeframe]} ATR ${entryTimeframe} limit. Wait for a tighter setup.`,
      generatedAt,
      candleTime: lastCandle.time,
      rsi14Value: rsi,
      stochasticValue,
      setupEvaluated: true,
    });
  }

  const takeProfit = entry + (isBuy ? 2 : -2) * riskDistance;
  return {
    symbol,
    direction: trend.direction,
    trendDirection: trend.direction,
    pullbackConfirmed: true,
    pullbackEvaluated: true,
    trendTimeframe: "D1",
    entryTimeframe,
    entryMin,
    entryMax,
    stopLoss,
    takeProfit,
    riskReward: 2,
    targetBasis: "2R trend-continuation target",
    status: "Waiting",
    reason: `${isBuy ? "Bullish" : "Bearish"} daily trend aligns with ${entryTimeframe} EMA structure, RSI ${rsi.toFixed(1)}, and stochastic momentum. The setup follows the prevailing trend; overbought/oversold readings alone do not trigger a reversal.`,
    generatedAt,
    expiresAt: new Date(Date.parse(generatedAt) + 12 * 60 * 60 * 1000).toISOString(),
    signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
    candleTime: lastCandle.time,
    riskPercent: 1,
    rsi14: rsi,
    stochasticK: stochasticValue.k,
    stochasticD: stochasticValue.d,
  };
}
