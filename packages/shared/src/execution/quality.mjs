// Execution quality: what the broker actually gave, against what each order
// was sized on. Slippage is measured in the direction that hurts the trader
// (paying more to buy, receiving less to sell), in pips and as a share of the
// trade's risk (R), because a pip on a tight stop costs far more than on a
// wide one.

import { getInstrument } from "../instruments/registry.mjs";

/**
 * @typedef {{
 *   connectionId: string | null, account: string, symbol: string, direction: "BUY" | "SELL",
 *   plannedEntry: number, fillPrice: number, stopLoss: number,
 *   fillSeconds: number | null, filledAt: string,
 * }} Fill
 * @typedef {{ connectionId: string | null, account: string, state: string, count: number }} Outcome
 */

const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

/** One fill's slippage: positive = worse for the trader. Null when it cannot be measured. */
export function slippageOf(fill) {
  const instrument = getInstrument(fill.symbol);
  const risk = Math.abs(fill.plannedEntry - fill.stopLoss);
  if (!instrument || !(fill.plannedEntry > 0) || !(fill.fillPrice > 0) || !(risk > 0)) return null;
  const adverse = (fill.fillPrice - fill.plannedEntry) * (fill.direction === "BUY" ? 1 : -1);
  return {
    pips: adverse / instrument.pipSize,
    r: adverse / risk,
    seconds: Number.isFinite(fill.fillSeconds) && fill.fillSeconds >= 0 ? fill.fillSeconds : null,
  };
}

function summarize(items) {
  const measured = items.filter((item) => item.slip);
  const pips = measured.map((item) => item.slip.pips);
  const rs = measured.map((item) => item.slip.r);
  const seconds = measured.map((item) => item.slip.seconds).filter((value) => value !== null);
  const worst = [...measured].sort((a, b) => b.slip.r - a.slip.r)[0] ?? null;
  return {
    fills: measured.length,
    avgPips: mean(pips),
    avgR: mean(rs),
    /** Share of fills worse than planned. */
    worsePct: measured.length ? (measured.filter((item) => item.slip.pips > 0).length / measured.length) * 100 : null,
    betterPct: measured.length ? (measured.filter((item) => item.slip.pips < 0).length / measured.length) * 100 : null,
    medianSeconds: seconds.length ? [...seconds].sort((a, b) => a - b)[Math.floor(seconds.length / 2)] : null,
    worst: worst ? { symbol: worst.symbol, filledAt: worst.filledAt, pips: worst.slip.pips, r: worst.slip.r } : null,
  };
}

/**
 * The full report.
 * @param {{ fills: Fill[], outcomes: Outcome[] }} input
 */
export function executionQuality({ fills, outcomes }) {
  const items = fills.map((fill) => ({ ...fill, slip: slippageOf(fill) }));
  const group = (keyOf) => {
    const groups = new Map();
    for (const item of items) {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups;
  };

  // Every account with fills or with orders the broker refused: one that refuses
  // everything has no fills, and is exactly the account to show.
  const byAccount = group((item) => item.connectionId ?? "none");
  for (const outcome of outcomes) {
    const key = outcome.connectionId ?? "none";
    if (!byAccount.has(key) && outcome.state === "failed" && outcome.count > 0) byAccount.set(key, []);
  }
  const accounts = [...byAccount].map(([connectionId, list]) => {
    const states = outcomes.filter((outcome) => (outcome.connectionId ?? "none") === connectionId);
    const count = (names) => states.filter((outcome) => names.includes(outcome.state)).reduce((sum, outcome) => sum + outcome.count, 0);
    const sent = count(["open", "closed", "failed"]);
    return {
      connectionId,
      account: list[0]?.account ?? states[0]?.account ?? "Unknown account",
      ...summarize(list),
      failed: count(["failed"]),
      /** Orders the broker refused out of those sent to it. */
      failedPct: sent > 0 ? (count(["failed"]) / sent) * 100 : null,
    };
  }).sort((a, b) => b.fills - a.fills);

  const markets = [...group((item) => item.symbol)].map(([symbol, list]) => ({ symbol, ...summarize(list) })).sort((a, b) => b.fills - a.fills);
  const hours = [...group((item) => new Date(item.filledAt).getUTCHours())]
    .map(([hour, list]) => ({ hour: Number(hour), ...summarize(list) }))
    .sort((a, b) => a.hour - b.hour);

  // The most and least costly accounts, once each has enough fills to compare.
  const comparable = accounts.filter((account) => account.fills >= 10 && account.avgR !== null);
  const comparison = comparable.length >= 2
    ? (() => {
        const sorted = [...comparable].sort((a, b) => a.avgR - b.avgR);
        return { best: sorted[0].account, worst: sorted.at(-1).account, extraR: sorted.at(-1).avgR - sorted[0].avgR };
      })()
    : null;

  return { overall: summarize(items), accounts, markets, hours, comparison };
}
