// Paper-trade money math for any registry instrument, in US dollars.
// Thin wrappers over instruments/sizing.mjs kept for existing callers; new
// code should call positionSize and pointValuePerLot directly.
//
// Markets quoted in a currency other than USD (GER40, UK100, EUR/GBP) need
// `rates`, e.g. { "EUR/USD": 1.08 }; FX pairs convert with their own price.

import { getInstrument } from "./instruments/registry.mjs";
import { pointValuePerLot } from "./instruments/sizing.mjs";

function instrumentFor(symbol, message) {
  const instrument = getInstrument(symbol);
  if (!instrument) throw new Error(message);
  return instrument;
}

const positive = (...values) => values.every((value) => Number.isFinite(value) && value > 0);

export function calculatePaperTradeRiskUsd({ symbol, sizeLots, entry, stop, rates = {} }) {
  const instrument = instrumentFor(symbol, "Invalid inputs for paper-trade risk calculation.");
  if (!positive(sizeLots, entry, stop)) throw new Error("Invalid inputs for paper-trade risk calculation.");
  const points = Math.abs(entry - stop) / instrument.pipSize;
  return points * pointValuePerLot(instrument, entry, "USD", rates) * sizeLots;
}

export function calculateRiskBasedLotSize({ symbol, entry, stop, maxRiskUsd, lotStep, rates = {} }) {
  const instrument = instrumentFor(symbol, "Invalid inputs for risk-based paper-trade lot sizing.");
  const step = lotStep ?? instrument.lotStep;
  if (!positive(entry, stop, maxRiskUsd, step) || entry === stop) {
    throw new Error("Invalid inputs for risk-based paper-trade lot sizing.");
  }
  const riskPerLot = (Math.abs(entry - stop) / instrument.pipSize) * pointValuePerLot(instrument, entry, "USD", rates);
  let lotSteps = Math.floor(maxRiskUsd / riskPerLot / step + 1e-10);
  while (lotSteps > 0 && riskPerLot * lotSteps * step > maxRiskUsd) {
    lotSteps -= 1;
  }
  const lots = Number((lotSteps * step).toFixed(8));
  return lots >= instrument.minLots ? lots : 0;
}

export function calculatePaperTradePnl({ symbol, side, sizeLots, entry, price, rates = {} }) {
  const instrument = instrumentFor(symbol, "Invalid inputs for paper-trade P&L calculation.");
  if ((side !== "Long" && side !== "Short") || !positive(sizeLots, entry, price)) {
    throw new Error("Invalid inputs for paper-trade P&L calculation.");
  }
  const direction = side === "Long" ? 1 : -1;
  // The point value is fixed at entry, as in the backtest engine.
  return direction * ((price - entry) / instrument.pipSize) * pointValuePerLot(instrument, entry, "USD", rates) * sizeLots;
}
