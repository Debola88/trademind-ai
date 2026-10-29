export type TrendTradingCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type TrendTradingSignal = {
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
  rsi14: number | null;
  stochasticK: number | null;
  stochasticD: number | null;
};

export function buildTrendTradingSignal(options: {
  symbol: string;
  dailyCandles: TrendTradingCandle[];
  h4Candles?: TrendTradingCandle[];
  h1Candles?: TrendTradingCandle[];
  generatedAt?: string;
  maxStopAtrByTimeframe?: { H1?: number; H4?: number } | null;
}): TrendTradingSignal;
