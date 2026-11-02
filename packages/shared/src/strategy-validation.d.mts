export declare const GO_LIVE_THRESHOLDS: Readonly<{
  minTrades: number;
  minProfitFactor: number;
}>;

export type RSummary = {
  trades: number;
  avgR: number | null;
  stdR: number | null;
  ciLowR: number | null;
  ciHighR: number | null;
  winRatePct: number | null;
  profitFactor: number | null;
  totalR: number;
};

export type MonteCarloRisk = {
  runs: number;
  tradesPerRun: number;
  riskPercent: number;
  medianMaxDrawdownPct: number;
  p95MaxDrawdownPct: number;
  medianReturnPct: number;
  p5ReturnPct: number;
  probabilityOfLossPct: number;
};

export type GoLiveCheck = {
  id: "sample" | "expectancy" | "confidence" | "profit-factor";
  label: string;
  passed: boolean;
  actual: string;
};

export type GoLiveGate = {
  passed: boolean;
  checks: GoLiveCheck[];
  summary: RSummary;
};

export declare function summarizeR(rValues: number[]): RSummary;

export declare function monteCarloRisk(
  rValues: number[],
  options?: { runs?: number; riskPercent?: number; seed?: number },
): MonteCarloRisk | null;

export declare function evaluateGoLiveGate(
  rValues: number[],
  thresholds?: { minTrades: number; minProfitFactor: number },
): GoLiveGate;
