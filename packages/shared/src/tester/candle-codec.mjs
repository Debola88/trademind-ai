// Compact transport format for candles: one array per field instead of an
// object per candle, with times as whole epoch seconds.

export function encodeCandles(candles) {
  return {
    count: candles.length,
    times: candles.map((candle) => Math.floor(Date.parse(candle.time) / 1000)),
    open: candles.map((candle) => candle.open),
    high: candles.map((candle) => candle.high),
    low: candles.map((candle) => candle.low),
    close: candles.map((candle) => candle.close),
  };
}

/** Rebuilds candle objects, rejecting malformed or non-chronological data. */
export function decodeCandles(payload) {
  const fields = ["times", "open", "high", "low", "close"];
  if (
    payload === null ||
    typeof payload !== "object" ||
    !fields.every((field) => Array.isArray(payload[field])) ||
    !fields.every((field) => payload[field].length === payload.times.length)
  ) {
    throw new Error("The candle data is malformed.");
  }
  const candles = [];
  for (let index = 0; index < payload.times.length; index += 1) {
    const values = [payload.times[index], payload.open[index], payload.high[index], payload.low[index], payload.close[index]];
    if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) {
      throw new Error("The candle data contains an invalid value.");
    }
    if (index > 0 && payload.times[index] <= payload.times[index - 1]) {
      throw new Error("The candle data is not in chronological order.");
    }
    candles.push({
      time: new Date(payload.times[index] * 1000).toISOString(),
      open: payload.open[index],
      high: payload.high[index],
      low: payload.low[index],
      close: payload.close[index],
    });
  }
  return candles;
}
