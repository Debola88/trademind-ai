export const GAP_MIN_TRADES: number;
export function sealedTradeR(entries: { seq: number; kind: string; sourceKey: string; payload: any }[]): number[];
export type RealityGap = {
  trades: number;
  minTrades: number;
  testAvgR: number | null;
  forwardAvgR: number | null;
  gapR: number | null;
  low: number | null;
  high: number | null;
  verdict: "untested" | "too_few" | "below" | "above" | "consistent";
  note: string;
};
export function realityGap(backtest: { avgR: number | null } | null, sealedR: number[]): RealityGap;
