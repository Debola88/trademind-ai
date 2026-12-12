export type Fill = {
  connectionId: string | null;
  account: string;
  symbol: string;
  direction: "BUY" | "SELL";
  plannedEntry: number;
  fillPrice: number;
  stopLoss: number;
  /** Seconds from sending the order to the broker's fill (from the execution log). */
  fillSeconds: number | null;
  filledAt: string;
};
export type Outcome = { connectionId: string | null; account: string; state: string; count: number };

export type Slippage = { pips: number; r: number; seconds: number | null };

export type QualitySummary = {
  fills: number;
  avgPips: number | null;
  avgR: number | null;
  worsePct: number | null;
  betterPct: number | null;
  medianSeconds: number | null;
  worst: { symbol: string; filledAt: string; pips: number; r: number } | null;
};

export type ExecutionQuality = {
  overall: QualitySummary;
  accounts: Array<QualitySummary & { connectionId: string; account: string; failed: number; failedPct: number | null }>;
  markets: Array<QualitySummary & { symbol: string }>;
  hours: Array<QualitySummary & { hour: number }>;
  comparison: { best: string; worst: string; extraR: number } | null;
};

export declare function slippageOf(fill: Fill): Slippage | null;
export declare function executionQuality(input: { fills: Fill[]; outcomes: Outcome[] }): ExecutionQuality;
