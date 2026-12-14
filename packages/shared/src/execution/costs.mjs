// Your own trading costs, learned from your own fills.
//
// The tester assumes a typical spread and slippage for each market. Once a
// user has real fills, the cost they actually paid can replace that guess, so
// a test says what the strategy would have done at THEIR broker. Entry
// slippage is measured against the planned entry (it includes the spread the
// order paid), so the calibrated figure can only err on the cautious side.

import { getInstrument } from "../instruments/registry.mjs";
import { slippageOf } from "./quality.mjs";

/** Fewest fills on a market before its measured cost is trusted. */
export const MIN_FILLS_FOR_OWN_COSTS = 10;

/** The mean after dropping the best and worst 5% of values (so one freak fill does not move it). */
export function trimmedMean(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const cut = sorted.length >= 20 ? Math.floor(sorted.length * 0.05) : 0;
  const kept = sorted.slice(cut, sorted.length - cut);
  return kept.reduce((sum, value) => sum + value, 0) / kept.length;
}

/**
 * Measured entry cost per market, for markets with enough fills.
 * `slippagePips` is what the tester should use in place of its default: never
 * below zero (a lucky stretch is not a reason to assume free fills) and never
 * above 10 times the default (a bad data stretch must not wreck every test).
 * @param {import("./quality.mjs").Fill[]} fills
 * @returns {Array<{ symbol: string, fills: number, measuredPips: number, defaultSlippagePips: number, slippagePips: number }>}
 */
export function measuredCosts(fills, minFills = MIN_FILLS_FOR_OWN_COSTS) {
  const bySymbol = new Map();
  for (const fill of fills) {
    const slip = slippageOf(fill);
    if (!slip) continue;
    if (!bySymbol.has(fill.symbol)) bySymbol.set(fill.symbol, []);
    bySymbol.get(fill.symbol).push(slip.pips);
  }
  const markets = [];
  for (const [symbol, pips] of bySymbol) {
    const instrument = getInstrument(symbol);
    if (!instrument || pips.length < minFills) continue;
    const measuredPips = trimmedMean(pips);
    const defaultSlippagePips = instrument.defaultCosts.slippagePoints;
    markets.push({
      symbol,
      fills: pips.length,
      measuredPips,
      defaultSlippagePips,
      slippagePips: Math.min(Math.max(measuredPips, 0), defaultSlippagePips * 10),
    });
  }
  return markets.sort((a, b) => b.fills - a.fills);
}

/** The tester's costs for one market with the user's measured slippage put in. */
export function withMeasuredSlippage(costs, market) {
  return { ...costs, slippagePips: market.slippagePips };
}
