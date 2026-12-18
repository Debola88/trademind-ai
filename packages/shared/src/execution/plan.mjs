// Whether, and how large, a real order may be for a strategy signal, given the
// broker's live price and account. Pure: the execution service supplies the
// numbers. The same rules apply when an order is created and again, with a
// fresh price, the moment it is submitted after approval.

import { positionSize } from "../instruments/sizing.mjs";

/**
 * @param {{
 *   instrument: import("../instruments/registry.mjs").Instrument,
 *   signal: { direction: "BUY" | "SELL", stopLoss: number, takeProfit: number | null },
 *   quote: { bid: number, ask: number },
 *   balance: number,
 *   accountCurrency: string,
 *   rates?: Record<string, number>,
 *   strategyRiskPercent: number,
 *   minRewardRisk?: number,
 *   limits: { maxRiskPercent: number, maxLeverage: number, maxOpenPositions: number, maxDailyLossPercent: number },
 *   openPositions: number,
 *   lossToday: number,
 * }} input
 */
/** A price for a message: no more digits than a person can use (1.07599536 reads as 1.07600). */
export function shortPrice(value) {
  if (!Number.isFinite(value)) return String(value);
  const size = Math.abs(value);
  return value.toFixed(size >= 1000 ? 1 : size >= 100 ? 2 : size >= 10 ? 3 : 5);
}

export function planBrokerOrder(input) {
  const { instrument, signal, quote, balance, limits } = input;
  if (!(balance > 0)) return { ok: false, reason: "The broker account has no balance." };
  if (input.openPositions >= limits.maxOpenPositions) {
    return { ok: false, reason: `Already at the limit of ${limits.maxOpenPositions} open positions for this strategy.` };
  }
  if (input.lossToday >= balance * (limits.maxDailyLossPercent / 100)) {
    return { ok: false, reason: `Today's losses have reached the ${limits.maxDailyLossPercent}% daily limit.` };
  }
  if (!(quote.bid > 0) || !(quote.ask >= quote.bid)) return { ok: false, reason: "The broker gave no usable price." };

  const isLong = signal.direction === "BUY";
  // A market order fills at the ask to buy and the bid to sell.
  const entry = isLong ? quote.ask : quote.bid;
  const { stopLoss, takeProfit } = signal;
  // Some accounts quote a market in other units (points, cents). If the
  // broker's price is nowhere near the strategy's stop, the two are on
  // different scales, and no order may be sized from them.
  const scale = entry / stopLoss;
  if (!(scale > 0.5 && scale < 2)) {
    return { ok: false, reason: `The broker's price (${shortPrice(entry)}) is on a different scale from the strategy's stop (${shortPrice(stopLoss)}). This market may be quoted in other units on this account, so no order was placed.` };
  }
  const levelsValid = isLong
    ? stopLoss < entry && (takeProfit === null || takeProfit > entry)
    : stopLoss > entry && (takeProfit === null || takeProfit < entry);
  if (!levelsValid) return { ok: false, reason: "Price has already moved past the strategy's levels." };
  const rewardRisk = takeProfit === null ? null : Math.abs(takeProfit - entry) / Math.abs(entry - stopLoss);
  if (input.minRewardRisk !== undefined && rewardRisk !== null && rewardRisk < input.minRewardRisk) {
    return { ok: false, reason: `Reward to risk at the live price is ${rewardRisk.toFixed(2)}R, below the strategy's ${input.minRewardRisk}R minimum.` };
  }

  // The strategy's own risk, never more than the user's limit for this strategy.
  const riskPercent = Math.min(input.strategyRiskPercent, limits.maxRiskPercent);
  let size;
  try {
    size = positionSize({
      instrument,
      balance,
      riskPercent,
      entry,
      stopLoss,
      accountCurrency: input.accountCurrency,
      rates: input.rates ?? {},
      // The fill price already includes the spread; allow for slippage and commission.
      costs: { spreadPoints: 0, slippagePoints: instrument.defaultCosts.slippagePoints, commissionPerLotPerSide: instrument.defaultCosts.commissionPerLotPerSide },
      maxLeverage: limits.maxLeverage,
    });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The position could not be sized." };
  }
  if (size.lots === 0) {
    return {
      ok: false,
      reason: size.rejected === "below_minimum_size"
        ? `The position for ${riskPercent}% risk is below the smallest tradable size.`
        : "The position would exceed the leverage limit.",
    };
  }
  return { ok: true, entry, units: size.units, lots: size.lots, riskAmount: size.riskAmount, riskPercent, rewardRisk, cappedBy: size.cappedBy };
}
