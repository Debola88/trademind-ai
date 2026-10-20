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
  if (Array.isArray(h1Candles) && h1Candles.length > 0) {
    return "H1";
  }
  if (Array.isArray(h4Candles) && h4Candles.length > 0) {
    return "H4";
  }
  return "WAIT";
}

export function buildTrendPullbackSignal({
  symbol,
  dailyCandles,
  h4Candles = [],
  h1Candles = [],
  generatedAt = new Date().toISOString(),
  accountRiskPercent = 1,
}) {
  const trend = identifyDailyTrend(dailyCandles);
  const validationCandles = resolveEntryTimeframe(h4Candles, h1Candles);

  if (trend.direction === "WAIT") {
    return {
      symbol,
      direction: "WAIT",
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
      expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const timeFrameCandles = validationCandles === "H1" ? h1Candles : h4Candles;
  if (!Array.isArray(timeFrameCandles) || timeFrameCandles.length < 20) {
    return {
      symbol,
      direction: "WAIT",
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin: null,
      entryMax: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      status: "Waiting",
      reason: `Not enough ${validationCandles} candles to validate a pullback entry.`,
      generatedAt,
      expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const recent = timeFrameCandles.slice(-20);
  const lastCandle = recent.at(-1);
  const previousCandle = recent.at(-2) ?? lastCandle;
  if (!lastCandle || !previousCandle) {
    return {
      symbol,
      direction: "WAIT",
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
      expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: dailyCandles.at(-1)?.time ?? null,
      riskPercent: accountRiskPercent,
    };
  }

  const ema20 = ema(recent.map((candle) => candle.close), 20).at(-1) ?? lastCandle.close;
  const recentLow = Math.min(...recent.map((candle) => candle.low));
  const recentHigh = Math.max(...recent.map((candle) => candle.high));
  const recentClose = recent.at(-1)?.close ?? lastCandle.close;
  const atrValue = atr(recent, 14);

  if (trend.direction === "BUY") {
    const hasPullbackConfirmation =
      lastCandle.close > ema20 &&
      lastCandle.close > previousCandle.close &&
      lastCandle.low <= recentClose + atrValue * 0.5;

    if (!hasPullbackConfirmation) {
      return {
        symbol,
        direction: "WAIT",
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
        expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
        signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
        candleTime: lastCandle.time,
        riskPercent: accountRiskPercent,
      };
    }

    const entryMin = Math.max(lastCandle.low, recentLow);
    const entryMax = lastCandle.close;
    const stopLoss = Math.min(recentLow, ema20) - atrValue * 0.75;
    const riskDistance = Math.max(entryMin - stopLoss, 0.0000001);
    const takeProfit = entryMax + riskDistance * 2;
    const riskReward = Number((Math.abs(takeProfit - entryMax) / riskDistance).toFixed(2));

    return {
      symbol,
      direction: "BUY",
      trendTimeframe: "D1",
      entryTimeframe: validationCandles,
      entryMin,
      entryMax,
      stopLoss,
      takeProfit,
      riskReward,
      status: "Waiting",
      reason: `Bullish daily trend confirmed. Price pulled back into support and the latest ${validationCandles} candle closed above the pullback zone and the short-term EMA.`,
      generatedAt,
      expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }

  const hasPullbackConfirmation =
    lastCandle.close < ema20 &&
    lastCandle.close < previousCandle.close &&
    lastCandle.high >= recentClose - atrValue * 0.5;

  if (!hasPullbackConfirmation) {
    return {
      symbol,
      direction: "WAIT",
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
      expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
      signalId: `${symbol.toUpperCase()}-${Date.parse(generatedAt)}`,
      candleTime: lastCandle.time,
      riskPercent: accountRiskPercent,
    };
  }

  const entryMin = lastCandle.close;
  const entryMax = Math.min(lastCandle.high, recentHigh);
  const stopLoss = Math.max(recentHigh, ema20) + atrValue * 0.75;
  const riskDistance = Math.max(stopLoss - entryMax, 0.0000001);
  const takeProfit = entryMin - riskDistance * 2;
  const riskReward = Number((Math.abs(entryMin - takeProfit) / riskDistance).toFixed(2));

  return {
    symbol,
    direction: "SELL",
    trendTimeframe: "D1",
    entryTimeframe: validationCandles,
    entryMin,
    entryMax,
    stopLoss,
    takeProfit,
    riskReward,
    status: "Waiting",
    reason: `Bearish daily trend confirmed. Price retraced into resistance and the latest ${validationCandles} candle closed below the pullback zone and the short-term EMA.`,
    generatedAt,
    expiresAt: new Date(Date.parse(generatedAt) + 1000 * 60 * 60 * 12).toISOString(),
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
