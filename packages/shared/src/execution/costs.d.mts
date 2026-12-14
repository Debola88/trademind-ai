import type { Fill } from "./quality.mjs";

export declare const MIN_FILLS_FOR_OWN_COSTS: number;
export declare function trimmedMean(values: number[]): number | null;
export type MeasuredCost = {
  symbol: string;
  fills: number;
  /** Average pips the entries cost against the plan (trimmed). */
  measuredPips: number;
  defaultSlippagePips: number;
  /** What the tester should use for this market's slippage. */
  slippagePips: number;
};
export declare function measuredCosts(fills: Fill[], minFills?: number): MeasuredCost[];
export declare function withMeasuredSlippage<T extends { slippagePips: number }>(costs: T, market: { slippagePips: number }): T;
