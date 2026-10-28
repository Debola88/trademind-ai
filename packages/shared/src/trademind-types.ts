export type PageId =
  | "overview"
  | "market-analysis"
  | "ai-signals"
  | "strategy-builder"
  | "backtesting"
  | "paper-trading"
  | "trade-history"
  | "settings";

import type { AiSignalAnalysis } from "./ai-signal-analysis";

export type Signal = {
  strategyName: "Trend Pullback" | "Trend Trading";
  stochasticK?: number;
  stochasticD?: number;
  pair: string;
  direction: "BUY" | "SELL" | "WAIT";
  timeframe: string;
  passed: number;
  total: number;
  rr: string;
  regime: string;
  note: string;
  time: string;
  price: number;
  ema20: number;
  ema50: number;
  rsi14: number;
  atr14: number;
  candleCount: number;
  entry: number;
  stop: number;
  target: number;
  targetBasis?: string;
  entryMin?: number;
  entryMax?: number;
  validFrom?: string;
  validUntil?: string;
  entryStatus?: "UPCOMING" | "MONITORING" | "STALE" | "READY" | "MISSED" | "INVALIDATED" | "EXPIRED";
  monitorPrice?: number;
  monitorTime?: string;
  dailyTrend: "Bullish" | "Bearish" | "Neutral";
  pullbackDetected: "Detected" | "Not detected" | "Not evaluated";
  entryConfirmation: "Confirmed" | "Waiting" | "Stale data" | "Not monitored";
  riskValidation: "Passed" | "Failed";
  finalDecision: "BUY" | "SELL" | "WAIT";
  ruleScore: number;
  ruleGrade: "A" | "B" | "C" | "D";
  rationale: string[];
  aiAnalysis?: AiSignalAnalysis;
  aiDisagreement?: boolean;
};

export type Position = {
  id: string;
  pair: string;
  side: "Long" | "Short";
  entry: string;
  current: string;
  stop: string;
  target: string;
  pnl: number;
  sizeLots: number;
  status: "OPEN" | "CLOSED";
  openedAt: string;
  closedAt: string | null;
  journal: string;
};

export type PaperRiskPolicy = {
  accountBalanceUsd: number;
  maxRiskPercent: number;
  maxRiskUsd: number;
};

export type MarketCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type MarketDataResponse = {
  symbol: string;
  interval: string;
  source: string;
  updatedAt: string;
  current: number;
  candles: MarketCandle[];
};
