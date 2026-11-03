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

export type CurvePoint = { trade: number; time: string; total: number };

/**
 * Keeps at most `max` points of a curve, always including the first and last,
 * so a stored report stays small while the chart keeps its shape.
 */
export function downsampleCurve(points: CurvePoint[], max = 300): CurvePoint[] {
  if (max < 2) throw new Error("A curve needs room for at least two points.");
  if (points.length <= max) return points;
  const picked: CurvePoint[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let index = 0; index < max; index += 1) {
    picked.push(points[Math.round(index * step)]);
  }
  return picked;
}
