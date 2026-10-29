export type TrendPullbackCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type TrendPullbackSignal = {
  symbol: string;
  direction: "BUY" | "SELL" | "WAIT";
  trendDirection: "BUY" | "SELL" | "WAIT";
  pullbackConfirmed: boolean;
  pullbackEvaluated: boolean;
  trendTimeframe: "D1";
  entryTimeframe: "H1" | "H4" | "WAIT";
  entryMin: number | null;
  entryMax: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  riskReward: number | null;
  targetBasis?: string;
  status: "Waiting";
  reason: string;
  generatedAt: string;
  expiresAt: string;
  signalId: string;
  candleTime: string | null;
  riskPercent: number;
};

export const defaultMaxStopAtrByTimeframe: {
  H1: number;
  H4: number;
};

export function resolveMaxStopAtrByTimeframe(config?: {
  H1?: number;
  H4?: number;
} | null): { H1: number; H4: number } | null;

export function buildTrendPullbackSignal(options: {
  symbol: string;
  dailyCandles: TrendPullbackCandle[];
  h4Candles?: TrendPullbackCandle[];
  h1Candles?: TrendPullbackCandle[];
  generatedAt?: string;
  accountRiskPercent?: number;
  maxStopAtrByTimeframe?: { H1?: number; H4?: number } | null;
  allowTwoRTargetFallback?: boolean;
}): TrendPullbackSignal;

export function buildTrendPullbackSignals(options: {
  symbol: string;
  dailyCandles: TrendPullbackCandle[];
  h4Candles?: TrendPullbackCandle[];
  h1Candles?: TrendPullbackCandle[];
  generatedAt?: string;
  accountRiskPercent?: number;
  maxStopAtrByTimeframe?: { H1?: number; H4?: number } | null;
  allowTwoRTargetFallback?: boolean;
}): TrendPullbackSignal[];
