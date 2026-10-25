export function filterClosedCandles(candles, durationMs, nowMs = Date.now()) {
  if (!Array.isArray(candles) || !Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error("Candles and a positive candle duration are required.");
  }
  if (!Number.isFinite(nowMs)) {
    throw new Error("A valid current timestamp is required.");
  }

  return candles
    .filter((candle) => {
      const start = Date.parse(candle.time);
      if (!Number.isFinite(start)) {
        throw new Error(`Invalid candle timestamp: ${candle.time}`);
      }
      return start + durationMs <= nowMs;
    })
    .sort((left, right) => Date.parse(left.time) - Date.parse(right.time));
}

export function evaluateTradePlanWindow({
  direction,
  entryMin,
  entryMax,
  stopLoss,
  takeProfit,
  validFromMs,
  validUntilMs,
  monitorCandles,
  nowMs = Date.now(),
}) {
  if (
    !["BUY", "SELL"].includes(direction) ||
    ![entryMin, entryMax, stopLoss, takeProfit, validFromMs, validUntilMs, nowMs]
      .every(Number.isFinite) ||
    entryMin > entryMax ||
    validUntilMs <= validFromMs
  ) {
    throw new Error("Invalid trade-plan window inputs.");
  }

  const latestCandle = monitorCandles.at(-1) ?? null;
  const base = {
    latestPrice: latestCandle?.close ?? null,
    latestObservedAt: latestCandle
      ? new Date(Date.parse(latestCandle.time) + 15 * 60 * 1000).toISOString()
      : null,
  };

  if (nowMs < validFromMs) {
    return { ...base, status: "UPCOMING" };
  }
  if (nowMs >= validUntilMs) {
    return { ...base, status: "EXPIRED" };
  }
  if (!latestCandle) {
    return { ...base, status: "STALE" };
  }
  const latestCloseMs = latestCandle
    ? Date.parse(latestCandle.time) + 15 * 60 * 1000
    : null;
  if (latestCloseMs == null || nowMs - latestCloseMs > 20 * 60 * 1000) {
    return { ...base, status: "STALE" };
  }

  const candles = monitorCandles.filter((candle) => {
    const candleStart = Date.parse(candle.time);
    const candleEnd = candleStart + 15 * 60 * 1000;
    return candleStart >= validFromMs && candleEnd <= validUntilMs;
  });

  let entryZoneTouched = false;
  for (const candle of candles) {
    if (entryZoneTouched) {
      const stopTouched = direction === "BUY"
        ? candle.low <= stopLoss
        : candle.high >= stopLoss;
      const targetTouched = direction === "BUY"
        ? candle.high >= takeProfit
        : candle.low <= takeProfit;
      if (stopTouched) {
        return { ...base, status: "INVALIDATED" };
      }
      if (targetTouched) {
        return { ...base, status: "MISSED" };
      }
      if (candle.close < entryMin || candle.close > entryMax) {
        return { ...base, status: "MISSED" };
      }
      continue;
    }

    const zoneTouched = candle.low <= entryMax && candle.high >= entryMin;
    const stopTouched = direction === "BUY"
      ? candle.low <= stopLoss
      : candle.high >= stopLoss;
    const targetTouched = direction === "BUY"
      ? candle.high >= takeProfit
      : candle.low <= takeProfit;

    if (zoneTouched && stopTouched) {
      return { ...base, status: "INVALIDATED" };
    }
    if (zoneTouched && targetTouched) {
      return { ...base, status: "MISSED" };
    }
    if (zoneTouched) {
      if (candle.close < entryMin || candle.close > entryMax) {
        return { ...base, status: "MISSED" };
      }
      entryZoneTouched = true;
      continue;
    }
    if (stopTouched) {
      return { ...base, status: "INVALIDATED" };
    }
    if (targetTouched) {
      return { ...base, status: "MISSED" };
    }
  }

  if (entryZoneTouched) {
    return { ...base, status: "READY" };
  }
  return { ...base, status: "MONITORING" };
}
