const supportedSymbols = new Set(["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]);

export function calculatePaperTradeRiskUsd({
  symbol,
  sizeLots,
  entry,
  stop,
}) {
  if (
    !supportedSymbols.has(symbol) ||
    ![sizeLots, entry, stop].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  ) {
    throw new Error("Invalid inputs for FX paper-trade risk calculation.");
  }

  const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const pipValuePerLot = symbol.endsWith("JPY")
    ? (100_000 * pip) / entry
    : 100_000 * pip;
  return (Math.abs(entry - stop) / pip) * pipValuePerLot * sizeLots;
}

export function calculatePaperTradePnl({
  symbol,
  side,
  sizeLots,
  entry,
  price,
}) {
  if (
    !supportedSymbols.has(symbol) ||
    (side !== "Long" && side !== "Short") ||
    ![sizeLots, entry, price].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  ) {
    throw new Error("Invalid inputs for FX paper-trade P&L calculation.");
  }

  const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const pipValuePerLot = symbol.endsWith("JPY")
    ? (100_000 * pip) / entry
    : 100_000 * pip;
  const direction = side === "Long" ? 1 : -1;
  return (
    direction *
    ((price - entry) / pip) *
    pipValuePerLot *
    sizeLots
  );
}
