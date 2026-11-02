import type { StrategyWalkForwardResult } from "@trademind/shared/backtest/walk-forward";

export function formatR(value: number | null | undefined) {
  if (value === null || value === undefined) return "n/a";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}R`;
}

/** Running total of R across all out-of-sample trades, oldest first. */
export function cumulativeR(results: StrategyWalkForwardResult[]) {
  const trades = results
    .flatMap((result) => result.outOfSampleTrades)
    .sort((a, b) => Date.parse(a.entryTime) - Date.parse(b.entryTime));
  let total = 0;
  return trades.map((trade, index) => {
    total += trade.netR;
    return { trade: index + 1, time: trade.entryTime.slice(0, 10), total: Number(total.toFixed(3)) };
  });
}
