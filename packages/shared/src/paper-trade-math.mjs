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

export function calculateRiskBasedLotSize({
  symbol,
  entry,
  stop,
  maxRiskUsd,
  lotStep = 0.01,
}) {
  if (
    !supportedSymbols.has(symbol) ||
    ![entry, stop, maxRiskUsd, lotStep].every(
      (value) => Number.isFinite(value) && value > 0,
    ) ||
    entry === stop
  ) {
    throw new Error("Invalid inputs for risk-based paper-trade lot sizing.");
  }

  const pip = symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const pipValuePerLot = symbol.endsWith("JPY")
    ? (100_000 * pip) / entry
    : 100_000 * pip;
  const riskPerLot = (Math.abs(entry - stop) / pip) * pipValuePerLot;
  let lotSteps = Math.floor(maxRiskUsd / riskPerLot / lotStep + 1e-10);
  while (lotSteps > 0 && riskPerLot * lotSteps * lotStep > maxRiskUsd) {
    lotSteps -= 1;
  }
  return Number((lotSteps * lotStep).toFixed(8));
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
