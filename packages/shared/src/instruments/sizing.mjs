// Money math for any registry instrument: what one point is worth, how big a
// position may be for a given risk, the margin it uses, and overnight
// financing. Everything is returned in the account currency.
//
// Exchange rates are passed in as mid prices keyed by registry symbol, for
// example { "EUR/USD": 1.0842, "USD/JPY": 151.2 }. Conversion uses the direct
// pair, then its inverse, then a route through USD.

export class ConversionError extends Error {
  constructor(from, to) {
    super(`No exchange rate to convert ${from} into ${to}. Provide ${from}/${to}, ${to}/${from} or both legs through USD.`);
    this.name = "ConversionError";
  }
}

function directRate(from, to, rates) {
  if (from === to) return 1;
  const direct = rates[`${from}/${to}`];
  if (Number.isFinite(direct) && direct > 0) return direct;
  const inverse = rates[`${to}/${from}`];
  if (Number.isFinite(inverse) && inverse > 0) return 1 / inverse;
  return null;
}

/** Rate that turns one unit of `from` into `to`. */
export function conversionRate(from, to, rates = {}) {
  const direct = directRate(from, to, rates);
  if (direct !== null) return direct;
  const toUsd = directRate(from, "USD", rates);
  const fromUsd = directRate("USD", to, rates);
  if (toUsd !== null && fromUsd !== null) return toUsd * fromUsd;
  throw new ConversionError(from, to);
}

export function convert(amount, from, to, rates = {}) {
  return amount * conversionRate(from, to, rates);
}

/** An FX instrument's own price is also a conversion rate, so it is always available. */
function withOwnPrice(instrument, price, rates) {
  return instrument.assetClass === "fx" ? { ...rates, [instrument.symbol]: price } : rates;
}

/** Value in the account currency of a one-point move on one lot. */
export function pointValuePerLot(instrument, price, accountCurrency = "USD", rates = {}) {
  const inQuote = instrument.contractSize * instrument.pipSize;
  return convert(inQuote, instrument.quoteCurrency, accountCurrency, withOwnPrice(instrument, price, rates));
}

/** Value in the account currency of one lot at `price` (the position's notional size). */
export function notionalPerLot(instrument, price, accountCurrency = "USD", rates = {}) {
  return convert(instrument.contractSize * price, instrument.quoteCurrency, accountCurrency, withOwnPrice(instrument, price, rates));
}

const roundDownToStep = (value, step) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number((Math.floor(value / step + 1e-9) * step).toFixed(decimals));
};

/**
 * Position size that loses `riskPercent` of the balance if the stop is hit,
 * with spread, slippage and commission included in that loss. The size is
 * rounded down to the instrument's lot step and kept within the leverage cap.
 *
 * Returns lots = 0 with a `rejected` reason when the trade cannot be taken.
 */
export function positionSize({
  instrument,
  balance,
  riskPercent,
  entry,
  stopLoss,
  accountCurrency = "USD",
  rates = {},
  costs = instrument.defaultCosts,
  maxLeverage = instrument.maxLeverageRetail,
}) {
  if (!(balance > 0) || !(riskPercent > 0) || !(entry > 0) || !(stopLoss > 0)) {
    throw new Error("Position sizing needs a positive balance, risk, entry and stop.");
  }
  const stopPoints = Math.abs(entry - stopLoss) / instrument.pipSize;
  if (!(stopPoints > 0)) return { lots: 0, rejected: "no_stop_distance" };

  const pointValue = pointValuePerLot(instrument, entry, accountCurrency, rates);
  const commission = convert(costs.commissionPerLotPerSide * 2, "USD", accountCurrency, rates);
  const costPoints = costs.spreadPoints + costs.slippagePoints * 2;
  const riskPerLot = (stopPoints + costPoints) * pointValue + commission;
  const riskAmount = balance * (riskPercent / 100);

  const leverage = Math.min(maxLeverage, instrument.maxLeverageRetail);
  const notional = notionalPerLot(instrument, entry, accountCurrency, rates);
  const maxLotsByLeverage = (balance * leverage) / notional;

  const wanted = riskAmount / riskPerLot;
  const cappedBy = wanted > maxLotsByLeverage ? "leverage" : null;
  const lots = roundDownToStep(Math.min(wanted, maxLotsByLeverage), instrument.lotStep);
  if (lots < instrument.minLots) {
    return { lots: 0, rejected: cappedBy ? "leverage" : "below_minimum_size", minLots: instrument.minLots, riskPerLot, pointValue };
  }

  return {
    lots,
    units: lots * instrument.contractSize,
    riskAmount: lots * riskPerLot,
    riskPerLot,
    pointValue,
    notional: lots * notional,
    marginRequired: (lots * notional) / leverage,
    effectiveLeverage: (lots * notional) / balance,
    cappedBy,
  };
}

/**
 * Financing for holding `lots` over `days` rollovers, signed: negative is a
 * charge, positive a credit. Uses the instrument's annual rates in basis points.
 */
export function financingAmount({ instrument, direction, lots, price, days, accountCurrency = "USD", rates = {} }) {
  if (!days) return 0;
  const rateBps = direction === "BUY" ? instrument.financing.longRateBps : instrument.financing.shortRateBps;
  const notional = lots * notionalPerLot(instrument, price, accountCurrency, rates);
  return notional * (rateBps / 10_000) * (days / 365);
}
