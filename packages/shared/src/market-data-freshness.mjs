export const marketTimeframeDurationMs = {
  "15min": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1day": 24 * 60 * 60 * 1000,
};

const maximumCandleAgeMs = {
  "15min": 30 * 60 * 1000,
  "1h": 90 * 60 * 1000,
  "4h": 6 * 60 * 60 * 1000,
  "1day": 48 * 60 * 60 * 1000,
};

const maximumFetchAgeMs = {
  "15min": 30 * 60 * 1000,
  "1h": 3 * 60 * 60 * 1000,
  "4h": 10 * 60 * 60 * 1000,
  "1day": 30 * 60 * 60 * 1000,
};

export function assessMarketDataFreshness({
  timeframe,
  candles,
  fetchedAt,
  nowMs = Date.now(),
}) {
  const durationMs = marketTimeframeDurationMs[timeframe];
  if (
    !durationMs ||
    !Array.isArray(candles) ||
    !Number.isFinite(nowMs)
  ) {
    throw new Error("Valid timeframe, candles, and current time are required.");
  }

  const latestClosedCandle = candles
    .filter((candle) => {
      const candleTime = Date.parse(candle.time);
      return Number.isFinite(candleTime) && candleTime + durationMs <= nowMs;
    })
    .at(-1) ?? null;
  const candleTimeMs = latestClosedCandle
    ? Date.parse(latestClosedCandle.time)
    : null;
  const candleCloseTimeMs = candleTimeMs == null
    ? null
    : candleTimeMs + durationMs;
  const candleAgeMs = candleCloseTimeMs == null
    ? null
    : nowMs - candleCloseTimeMs;
  const fetchedAtMs = typeof fetchedAt === "string"
    ? Date.parse(fetchedAt)
    : Number.NaN;
  const fetchAgeMs = Number.isFinite(fetchedAtMs)
    ? nowMs - fetchedAtMs
    : null;
  const fresh =
    latestClosedCandle !== null &&
    candleAgeMs !== null &&
    candleAgeMs >= 0 &&
    candleAgeMs <= maximumCandleAgeMs[timeframe] &&
    fetchAgeMs !== null &&
    fetchAgeMs >= 0 &&
    fetchAgeMs <= maximumFetchAgeMs[timeframe];

  return {
    status: fresh ? "FRESH" : "STALE",
    reason: fresh
      ? "Recent completed candles and a recent successful database sync are available."
      : latestClosedCandle === null
        ? "No completed candle is available for this timeframe."
        : fetchAgeMs === null || fetchAgeMs < 0
          ? "The last successful database sync time is unavailable or invalid."
          : fetchAgeMs > maximumFetchAgeMs[timeframe]
            ? "The last successful database sync is too old."
            : "The latest completed candle is too old.",
    latestCandleAt: candles.at(-1)?.time ?? null,
    latestClosedCandleAt: latestClosedCandle?.time ?? null,
    latestClosedCandleCloseAt:
      candleCloseTimeMs === null
        ? null
        : new Date(candleCloseTimeMs).toISOString(),
    candleAgeMs,
    fetchAgeMs,
  };
}
