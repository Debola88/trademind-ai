export type LabTrade = { entryMs: number; exitMs: number; r: number };
export type LabStrategy = { id: string; name: string; trades: LabTrade[] };

export type PortfolioReplay = {
  startingBalance: number;
  endingBalance: number;
  totalReturnPct: number;
  perYearPct: number;
  years: number;
  maxDrawdownPct: number;
  worstDayPct: number;
  worstWeekPct: number;
  worstMonthPct: number;
  bestMonthPct: number;
  losingMonths: number;
  months: number;
  monthly: Array<{ key: string; pct: number }>;
  /** Most of the balance at risk at once (sum of open trades' risk). */
  peakOpenRiskPct: number;
  tradesTaken: number;
  tradesSkipped: number;
  lossClusters: { count: number; worst: Array<{ day: string; losses: number; strategyIds: string[]; pct: number }> };
  strategies: Array<{ id: string; name: string; taken: number; skipped: number; winRatePct: number | null; contributionPct: number }>;
  /** Pearson correlation of daily results, in the order of `strategies`; null where it cannot be measured. */
  correlation: Array<Array<number | null>>;
  curve: Array<{ timeMs: number; equity: number }>;
  accepted: Array<LabTrade & { strategyId: string }>;
};

export type SizingRow = {
  riskPct: number;
  chanceWithinLimitPct: number;
  medianYearPct: number;
  badYearPct: number;
  medianDrawdownPct: number;
  badDrawdownPct: number;
  lossYearChancePct: number;
};

export declare function replayPortfolio(input: {
  strategies: LabStrategy[];
  riskPct: number;
  maxOpenPerStrategy?: number;
  maxOpenTotal?: number | null;
  startingBalance?: number;
}): PortfolioReplay | null;

export declare function correlationMatrix(
  strategies: LabStrategy[],
  trades: Array<LabTrade & { strategyId: string }>,
  firstMs: number,
  lastMs: number,
): Array<Array<number | null>>;

export declare const SIZING_STEPS: number[];

export declare function sizingAdvice(input: {
  trades: LabTrade[];
  maxDrawdownPct: number;
  confidence?: number;
  paths?: number;
  horizonDays?: number;
  seed?: number;
  steps?: number[];
}): { rows: SizingRow[]; recommended: SizingRow | null; tradingDays: number; confidence: number } | null;
