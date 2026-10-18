export const marketSymbols = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
export const marketTimeframes = ["15min", "1h", "4h", "1day"];

let calls = [];

export function resetIngestionMock() {
  calls = [];
}

export function ingestionCalls() {
  return calls;
}

export async function ingestProviderCandles(options) {
  calls.push(options);
  return {
    candlesStored: options.count,
    requestedCandles: options.count,
    firstCandleAt: "2026-01-01T00:00:00.000Z",
    lastCandleAt: "2026-01-01T01:00:00.000Z",
  };
}
